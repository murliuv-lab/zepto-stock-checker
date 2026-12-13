import { useEffect, useRef, useState } from "react"

import { geocode, search, type StoreResult } from "@/lib/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { Spinner } from "@/components/ui/spinner"

interface AreaResult {
  area: string
  status: "checking" | "done" | "error"
  inStock: StoreResult[]
  storesChecked: number
  message?: string
}

interface Props {
  pvid: string
  productName: string
}

const DEFAULT_AREAS = [
  "Bangalore, Karnataka",
  "Chennai, Tamil Nadu",
  "Delhi, Delhi",
  "Ghaziabad, Uttar Pradesh",
  "Gurgaon, Haryana",
  "Hyderabad, Telangana",
  "Kolkata, West Bengal",
  "Mumbai, Maharashtra",
  "Noida, Uttar Pradesh",
  "Pune, Maharashtra",
].join("\n")

export function MultiAreaScan({ pvid, productName }: Props) {
  const [areasText, setAreasText] = useState(DEFAULT_AREAS)
  const [results, setResults] = useState<AreaResult[]>([])
  const [running, setRunning] = useState(false)
  const [currentArea, setCurrentArea] = useState("")
  const cancelRef = useRef(false)
  const controllerRef = useRef<{ cancel: () => void } | null>(null)

  useEffect(() => () => {
    cancelRef.current = true
    controllerRef.current?.cancel()
  }, [])

  async function runScan() {
    const areas = [...new Set(areasText.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))]
    if (!areas.length || running) return
    if (areas.length > 30) {
      setResults([{ area: "Input", status: "error", inStock: [], storesChecked: 0, message: "Please scan at most 30 areas per run to keep requests low-volume." }])
      return
    }

    cancelRef.current = false
    setRunning(true)
    setResults([])
    try {
      for (const area of areas) {
        if (cancelRef.current) break
        setCurrentArea(area)
        setResults((prev) => [...prev, { area, status: "checking", inStock: [], storesChecked: 0 }])
        try {
          const location = await geocode(area)
          if (!location) throw new Error("Zepto could not find this area.")
          await new Promise<void>((resolve) => {
            let settled = false
            const finish = () => {
              if (settled) return
              settled = true
              controllerRef.current = null
              resolve()
            }
            const active = search(
              { pvid, lat: location.lat, lng: location.lng, radiusKm: 3, force: true },
              (event) => {
                if (cancelRef.current) {
                  controllerRef.current?.cancel()
                  finish()
                  return
                }
                if (event.type === "store_result") {
                  const store = event as unknown as StoreResult
                  setResults((prev) => prev.map((row) => row.area === area
                    ? { ...row, storesChecked: row.storesChecked + 1, inStock: store.status === "in_stock" ? [...row.inStock, store] : row.inStock }
                    : row))
                } else if (event.type === "done") {
                  setResults((prev) => prev.map((row) => row.area === area ? { ...row, status: "done" } : row))
                  finish()
                } else if (event.type === "error") {
                  setResults((prev) => prev.map((row) => row.area === area ? { ...row, status: "error", message: String(event.message ?? "Search failed") } : row))
                  finish()
                }
              }
            )
            controllerRef.current = {
              cancel: () => {
                active.cancel()
                finish()
              },
            }
          })
        } catch (error) {
          setResults((prev) => prev.map((row) => row.area === area
            ? { ...row, status: "error", message: error instanceof Error ? error.message : "Area lookup failed" }
            : row))
        }
      }
    } finally {
      setCurrentArea("")
      setRunning(false)
      controllerRef.current = null
    }
  }

  function cancelScan() {
    cancelRef.current = true
    controllerRef.current?.cancel()
    setCurrentArea("")
  }

  const available = results.filter((r) => r.inStock.length > 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Scan multiple cities / areas</CardTitle>
        <CardDescription>
          Check {productName} across a list of Zepto locations. One area is scanned at a time with a 3 km radius, using your phone's Zepto connection on Android.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Field>
          <FieldLabel htmlFor="multi-area-list">Areas to scan</FieldLabel>
          <Textarea
            id="multi-area-list"
            value={areasText}
            onChange={(e) => setAreasText(e.target.value)}
            rows={6}
            disabled={running}
            placeholder="One locality, neighbourhood, or city per line"
          />
          <FieldDescription>One area per line. You can paste the neighbourhood list here. Up to 30 areas per run; each location checks nearby serviceable dark stores.</FieldDescription>
        </Field>
        <div className="flex gap-2">
          <Button onClick={runScan} disabled={running || !areasText.trim()}>
            {running ? <><Spinner /> Scanning…</> : "Start multi-area scan"}
          </Button>
          {running && <Button variant="outline" onClick={cancelScan}>Stop</Button>}
        </div>
        {running && <p className="text-sm text-muted-foreground">Currently checking: {currentArea}</p>}
        {results.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">Scan results</span>
              <Badge variant="secondary">{available.length} areas with stock</Badge>
            </div>
            {results.map((row) => (
              <div key={row.area} className="rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm">{row.area}</span>
                  <Badge variant={row.status === "error" ? "destructive" : row.status === "checking" ? "secondary" : row.inStock.length ? "default" : "outline"}>
                    {row.status === "checking" ? "Checking" : row.status === "error" ? "Error" : row.inStock.length ? "In stock" : "No stock found"}
                  </Badge>
                </div>
                {row.status === "error" ? (
                  <p className="mt-1 text-xs text-destructive">{row.message}</p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">{row.storesChecked} stores checked · {row.inStock.length} in stock</p>
                )}
                {row.inStock.map((store) => (
                  <p key={store.store.id} className="mt-1 text-xs">
                    {store.store.name ?? "Zepto store"}{store.price != null ? ` · ₹${store.price}` : ""}
                  </p>
                ))}
              </div>
            ))}
          </div>
        )}
        <Alert>
          <AlertTitle>Important</AlertTitle>
          <AlertDescription>Stock is live only when the scan completes successfully. An API/handshake error is shown as an error, never as out of stock. Zepto's unofficial endpoints may change; keep scans occasional and personal.</AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  )
}
