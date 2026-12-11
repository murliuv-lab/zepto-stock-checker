package com.zeptofinder.app;

import android.app.Dialog;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.io.IOException;
import java.util.Iterator;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.Headers;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Native HTTP bridge plus a user-visible, embedded Zepto browser fallback.
 * The browser view is interactive and executes the site's JavaScript challenge;
 * it does not export browser cookies or bypass the site's access controls.
 */
@CapacitorPlugin(name = "ZeptoHttp")
public class ZeptoHttpPlugin extends Plugin {

    private static final MediaType JSON = MediaType.parse("application/json; charset=utf-8");

    private final OkHttpClient client = new OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .callTimeout(30, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build();

    private static boolean isAllowedZeptoUrl(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        String host = uri.getHost();
        if (host == null) return false;
        host = host.toLowerCase();
        return host.equals("zepto.com") || host.endsWith(".zepto.com")
                || host.equals("zeptonow.com") || host.endsWith(".zeptonow.com");
    }

    /**
     * Opens the supplied Zepto page in a native Android WebView dialog.
     * The user can interact with the site and complete any verification there.
     * Cookies remain in Android WebView's own cookie store and are deliberately
     * not copied into the API client's OkHttp session.
     */
    @PluginMethod
    public void openZeptoPage(PluginCall call) {
        String target = call.getString("url");
        Uri initial = target == null ? null : Uri.parse(target);
        if (!isAllowedZeptoUrl(initial)) {
            call.reject("Only HTTPS Zepto pages can be opened");
            return;
        }

        getActivity().runOnUiThread(() -> {
            Dialog dialog = new Dialog(getActivity());
            LinearLayout root = new LinearLayout(getActivity());
            root.setOrientation(LinearLayout.VERTICAL);

            Button close = new Button(getActivity());
            close.setText("Back to Zepto Finder");
            root.addView(close, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

            WebView web = new WebView(getActivity());
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            web.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return !isAllowedZeptoUrl(request.getUrl());
                }
            });
            root.addView(web, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

            close.setOnClickListener(v -> dialog.dismiss());
            dialog.setContentView(root);
            dialog.setOnDismissListener(ignored -> {
                String finalUrl = web.getUrl();
                web.stopLoading();
                web.destroy();
                JSObject result = new JSObject();
                result.put("url", finalUrl == null ? target : finalUrl);
                call.resolve(result);
            });
            dialog.show();
            if (dialog.getWindow() != null) {
                dialog.getWindow().setLayout(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT);
            }
            web.loadUrl(target);
        });
    }

    @PluginMethod
    public void request(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("url is required");
            return;
        }
        String method = call.getString("method", "GET").toUpperCase();
        boolean followRedirects = Boolean.TRUE.equals(call.getBoolean("followRedirects", true));

        Request.Builder rb = new Request.Builder().url(url);

        JSObject headers = call.getObject("headers");
        if (headers != null) {
            Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = headers.getString(k);
                if (v != null) rb.header(k, v);
            }
        }

        RequestBody body = null;
        if (!method.equals("GET") && !method.equals("HEAD")) {
            String bodyStr = call.getString("body", "");
            body = RequestBody.create(bodyStr == null ? "" : bodyStr, JSON);
        }
        rb.method(method, body);

        OkHttpClient c = followRedirects
                ? client
                : client.newBuilder().followRedirects(false).followSslRedirects(false).build();

        c.newCall(rb.build()).enqueue(new Callback() {
            @Override
            public void onFailure(Call callX, IOException e) {
                StringBuilder detail = new StringBuilder("request failed for ")
                        .append(callX.request().url().host()).append(": ");
                Throwable cause = e;
                int depth = 0;
                while (cause != null && depth < 6) {
                    if (depth > 0) detail.append(" | caused by: ");
                    detail.append(cause.getClass().getSimpleName())
                            .append(": ")
                            .append(cause.getMessage() == null ? "(no message)" : cause.getMessage());
                    cause = cause.getCause();
                    depth++;
                }
                call.reject(detail.toString(), e);
            }

            @Override
            public void onResponse(Call callX, Response response) {
                try (Response r = response) {
                    JSObject ret = new JSObject();
                    ret.put("status", r.code());
                    ret.put("url", r.request().url().toString());

                    JSObject hdrs = new JSObject();
                    JSONArray setCookies = new JSONArray();
                    Headers hh = r.headers();
                    for (int i = 0; i < hh.size(); i++) {
                        String name = hh.name(i);
                        String value = hh.value(i);
                        if (name.equalsIgnoreCase("set-cookie")) {
                            setCookies.put(value);
                        } else {
                            hdrs.put(name.toLowerCase(), value);
                        }
                    }
                    ret.put("headers", hdrs);
                    ret.put("setCookies", setCookies);

                    ResponseBody rbody = r.body();
                    ret.put("body", rbody != null ? rbody.string() : "");
                    call.resolve(ret);
                } catch (Exception e) {
                    call.reject("read failed: " + e.getMessage(), e);
                }
            }
        });
    }
}
