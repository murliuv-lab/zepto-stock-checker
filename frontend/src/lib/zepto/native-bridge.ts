// Native Android HTTP bridge and embedded Zepto browser fallback.
import { Capacitor, registerPlugin } from "@capacitor/core"

import type { BridgeRequest, BridgeResponse, HttpBridge } from "./http-bridge"

interface NativeResponse {
  status: number
  headers: Record<string, string>
  setCookies: string[]
  body: string
  url: string
}

interface ZeptoHttpPlugin {
  request(options: {
    method: string
    url: string
    headers?: Record<string, string>
    body?: string
    followRedirects?: boolean
  }): Promise<NativeResponse>
  openZeptoPage(options: { url: string }): Promise<{ url: string }>
}

const ZeptoHttp = registerPlugin<ZeptoHttpPlugin>("ZeptoHttp")

export class NativeHttpBridge implements HttpBridge {
  async request(req: BridgeRequest): Promise<BridgeResponse> {
    const res = await ZeptoHttp.request({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: req.body,
      followRedirects: req.followRedirects ?? true,
    })
    return {
      status: res.status,
      headers: res.headers ?? {},
      setCookies: res.setCookies ?? [],
      body: res.body ?? "",
      finalUrl: res.url ?? req.url,
    }
  }
}

/** Open a Zepto HTTPS page in the app's interactive Android WebView. */
export async function openZeptoPage(url: string): Promise<void> {
  if (Capacitor.getPlatform() === "android") {
    await ZeptoHttp.openZeptoPage({ url })
    return
  }
  window.open(url, "_blank", "noopener,noreferrer")
}
