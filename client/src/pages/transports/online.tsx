import { useState, useEffect, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import {
  Truck,
  MapPin,
  User,
  RefreshCw,
  Wifi,
  WifiOff,
  Thermometer,
  Droplets,
  Wind,
  AlertTriangle,
  CloudRain,
  CloudLightning,
  Cloud,
  Sun,
  CloudDrizzle,
  Eye,
  ArrowRight,
  Clock,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";

// ── Types ────────────────────────────────────────────────────────────────────

interface LocationInfo {
  id: string;
  name: string;
  city: string;
  state: string;
  latitude?: string | null;
  longitude?: string | null;
}

interface OnlineTransport {
  id: string;
  requestNumber: string | null;
  vehicleChassi: string;
  status: string;
  transitStartedAt: string | null;
  notes: string | null;
  client: { id: string; name: string } | null;
  driver: { id: string; name: string; phone: string } | null;
  originYard: LocationInfo | null;
  destination: LocationInfo | null;
  destinationType: "location" | "yard" | null;
}

interface WeatherCurrent {
  temperature_2m: number;
  precipitation: number;
  weathercode: number;
  windspeed_10m: number;
  relative_humidity_2m: number;
}

interface WeatherData {
  current: WeatherCurrent;
  hourly?: {
    precipitation_probability?: number[];
  };
}

interface InmetAlert {
  descricao?: string;
  status?: string;
  uf?: string[];
  municipios?: string[];
  inicio?: string;
  fim?: string;
  severidade?: string;
  instrucoes?: string;
}

// ── WMO Weather code helpers ─────────────────────────────────────────────────

function wmoLabel(code: number): string {
  if (code === 0) return "Céu limpo";
  if (code <= 3) return "Parcialmente nublado";
  if (code <= 48) return "Neblina / névoa";
  if (code <= 57) return "Garoa";
  if (code <= 67) return "Chuva";
  if (code <= 77) return "Neve";
  if (code <= 82) return "Pancadas de chuva";
  if (code <= 86) return "Neve com granizo";
  if (code === 95) return "Tempestade";
  if (code >= 96) return "Tempestade com granizo";
  return "Desconhecido";
}

type Severity = "ok" | "moderate" | "severe" | "extreme";

function wmoSeverity(code: number, precip: number): Severity {
  if (code >= 96) return "extreme";
  if (code === 95) return "severe";
  if ((code >= 80 && code <= 82) || (code >= 61 && code <= 67)) {
    return precip > 5 ? "severe" : "moderate";
  }
  if (code >= 51 && code <= 57) return "moderate";
  return "ok";
}

function WeatherIcon({ code, size = 18 }: { code: number; size?: number }) {
  const cls = `h-[${size}px] w-[${size}px]`;
  if (code === 0) return <Sun className={cn(cls, "text-yellow-400")} />;
  if (code <= 3) return <Cloud className={cn(cls, "text-slate-400")} />;
  if (code <= 48) return <Eye className={cn(cls, "text-slate-500")} />;
  if (code <= 67) return <CloudRain className={cn(cls, "text-blue-400")} />;
  if (code <= 82) return <CloudDrizzle className={cn(cls, "text-blue-500")} />;
  return <CloudLightning className={cn(cls, "text-orange-500")} />;
}

function severityBorder(s: Severity): string {
  if (s === "extreme") return "border-red-500 shadow-red-100";
  if (s === "severe") return "border-orange-400 shadow-orange-100";
  if (s === "moderate") return "border-yellow-400 shadow-yellow-50";
  return "border-border";
}

function severityBadge(s: Severity) {
  if (s === "extreme") return <Badge variant="destructive" className="text-xs">⚡ Tempestade</Badge>;
  if (s === "severe") return <Badge className="bg-orange-500 text-white text-xs">🌧️ Chuva forte</Badge>;
  if (s === "moderate") return <Badge className="bg-yellow-400 text-black text-xs">🌦️ Chuva moderada</Badge>;
  return null;
}

// ── Geocoding via Open-Meteo ──────────────────────────────────────────────────

async function geocodeCity(city: string, state: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const query = `${city}, ${state}, Brasil`;
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=5&language=pt&format=json`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const results: any[] = data.results ?? [];
    // prefer match within Brazil
    const br = results.find((r: any) => r.country_code === "BR" && r.admin1?.toLowerCase().includes(state.toLowerCase())) ?? results.find((r: any) => r.country_code === "BR") ?? results[0];
    if (!br) return null;
    return { lat: br.latitude, lng: br.longitude };
  } catch {
    return null;
  }
}

// ── Weather fetch ─────────────────────────────────────────────────────────────

async function fetchWeather(lat: number, lng: number): Promise<WeatherData | null> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation,weathercode,windspeed_10m,relative_humidity_2m&hourly=precipitation_probability&timezone=America%2FSao_Paulo&forecast_days=1`;
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ── Weather hook per location ─────────────────────────────────────────────────

function useLocationWeather(loc: LocationInfo | null) {
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!loc) return;
    setLoading(true);
    let lat = loc.latitude ? parseFloat(loc.latitude) : null;
    let lng = loc.longitude ? parseFloat(loc.longitude) : null;
    if (!lat || !lng) {
      const coords = await geocodeCity(loc.city, loc.state ?? "");
      if (coords) { lat = coords.lat; lng = coords.lng; }
    }
    if (lat && lng) {
      const data = await fetchWeather(lat, lng);
      setWeather(data);
    }
    setLoading(false);
  }, [loc?.id]);

  useEffect(() => { load(); }, [load]);

  return { weather, loading, reload: load };
}

// ── Weather display block ────────────────────────────────────────────────────

function WeatherBlock({ loc, label }: { loc: LocationInfo | null; label: string }) {
  const { weather, loading } = useLocationWeather(loc);

  if (!loc) return null;

  const cur = weather?.current;
  const maxRainProb = weather?.hourly?.precipitation_probability
    ? Math.max(...(weather.hourly.precipitation_probability.slice(0, 12)))
    : null;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
        <MapPin className="h-3 w-3" />
        {label}
      </div>
      <div className="text-sm font-medium">{loc.name}</div>
      <div className="text-xs text-muted-foreground">{loc.city} / {loc.state}</div>

      {loading && (
        <div className="flex gap-2 mt-1">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-12" />
          <Skeleton className="h-4 w-14" />
        </div>
      )}

      {!loading && cur && (
        <div className="flex items-center gap-3 flex-wrap mt-1">
          <div className="flex items-center gap-1 text-sm font-semibold">
            <WeatherIcon code={cur.weathercode} size={16} />
            {cur.temperature_2m.toFixed(0)}°C
          </div>
          <div className="flex items-center gap-1 text-xs text-blue-600">
            <Droplets className="h-3 w-3" />
            {cur.precipitation.toFixed(1)} mm
          </div>
          <div className="flex items-center gap-1 text-xs text-slate-500">
            <Wind className="h-3 w-3" />
            {cur.windspeed_10m.toFixed(0)} km/h
          </div>
          {maxRainProb !== null && maxRainProb > 30 && (
            <div className="flex items-center gap-1 text-xs text-indigo-600">
              <CloudRain className="h-3 w-3" />
              {maxRainProb}% chuva
            </div>
          )}
          <span className="text-xs text-muted-foreground italic">{wmoLabel(cur.weathercode)}</span>
        </div>
      )}

      {!loading && !cur && (
        <div className="text-xs text-muted-foreground italic mt-1">Clima indisponível</div>
      )}
    </div>
  );
}

// ── INMET alerts for a set of states ─────────────────────────────────────────

function InmetAlertsBlock({ states, alerts }: { states: string[]; alerts: InmetAlert[] }) {
  if (!states.length || !alerts.length) return null;

  const relevant = alerts.filter((a) => {
    if (!a.uf || !a.uf.length) return false;
    return a.uf.some((uf) => states.map((s) => s.toUpperCase()).includes(uf.toUpperCase()));
  });

  if (!relevant.length) return null;

  return (
    <div className="flex flex-col gap-1.5 mt-1">
      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
        <AlertTriangle className="h-3 w-3 text-orange-500" />
        Alertas INMET
      </div>
      {relevant.map((a, i) => (
        <div
          key={i}
          className={cn(
            "rounded-md px-2.5 py-2 text-xs border",
            a.severidade === "Perigo Potencial"
              ? "bg-yellow-50 border-yellow-200 text-yellow-800"
              : a.severidade === "Perigo"
              ? "bg-orange-50 border-orange-200 text-orange-800"
              : "bg-red-50 border-red-200 text-red-800",
          )}
        >
          <span className="font-medium">{a.descricao ?? "Alerta meteorológico"}</span>
          {a.severidade && <span className="ml-2 opacity-70">({a.severidade})</span>}
          {a.uf && <span className="ml-2 opacity-60">{a.uf.join(", ")}</span>}
        </div>
      ))}
    </div>
  );
}

// ── Transport Card ────────────────────────────────────────────────────────────

function TransportCard({ transport, alerts }: { transport: OnlineTransport; alerts: InmetAlert[] }) {
  // Determine card severity from weather — we use a lighter approach here
  // (the origin/destination weather hooks are inside WeatherBlock, so we track severity from both)
  const [originSeverity] = useState<Severity>("ok");
  const [destSeverity] = useState<Severity>("ok");

  const states = [transport.originYard?.state, transport.destination?.state]
    .filter(Boolean)
    .map((s) => s as string);

  const statusLabel = transport.status === "em_transito" ? "Em Trânsito" : "Aguardando Saída";
  const statusColor = transport.status === "em_transito" ? "bg-green-500" : "bg-blue-500";

  return (
    <Card className={cn("border-2 shadow-sm transition-all hover:shadow-md", severityBorder(originSeverity))}>
      {/* Header */}
      <CardHeader className="pb-3 pt-4 px-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge className={cn("text-xs text-white", statusColor)}>{statusLabel}</Badge>
            {transport.requestNumber && (
              <span className="text-xs font-mono text-muted-foreground">#{transport.requestNumber}</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Truck className="h-3.5 w-3.5" />
            <span className="font-mono font-semibold text-foreground">{transport.vehicleChassi}</span>
          </div>
        </div>

        <div className="flex items-center gap-4 mt-2 text-sm flex-wrap">
          {transport.client && (
            <div className="flex items-center gap-1 text-muted-foreground">
              <span className="font-medium text-foreground">{transport.client.name}</span>
            </div>
          )}
          {transport.driver ? (
            <div className="flex items-center gap-1 text-muted-foreground">
              <User className="h-3.5 w-3.5" />
              <span>{transport.driver.name}</span>
            </div>
          ) : (
            <div className="flex items-center gap-1 text-muted-foreground italic text-xs">
              <User className="h-3.5 w-3.5" />
              Sem motorista
            </div>
          )}
          {transport.transitStartedAt && (
            <div className="flex items-center gap-1 text-muted-foreground text-xs">
              <Clock className="h-3 w-3" />
              {formatDistanceToNow(new Date(transport.transitStartedAt), { addSuffix: true, locale: ptBR })}
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="px-4 pb-4 flex flex-col gap-4">
        {/* Route */}
        <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-start">
          <WeatherBlock loc={transport.originYard} label="Origem" />
          <div className="pt-6">
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
          </div>
          <WeatherBlock loc={transport.destination} label="Destino" />
        </div>

        {/* INMET Alerts */}
        <InmetAlertsBlock states={states} alerts={alerts} />
      </CardContent>
    </Card>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function RotasOnlinePage() {
  const [lastRefresh, setLastRefresh] = useState(new Date());
  const [autoRefresh, setAutoRefresh] = useState(true);

  const {
    data: transports,
    isLoading: transportsLoading,
    refetch: refetchTransports,
    isRefetching,
  } = useQuery<OnlineTransport[]>({
    queryKey: ["/api/transports/online"],
    queryFn: () => apiRequest("GET", "/api/transports/online").then((r) => r.json()),
    refetchInterval: autoRefresh ? 2 * 60 * 1000 : false,
    staleTime: 60 * 1000,
  });

  const { data: inmetAlerts = [] } = useQuery<InmetAlert[]>({
    queryKey: ["/api/weather/inmet-alerts"],
    queryFn: () => apiRequest("GET", "/api/weather/inmet-alerts").then((r) => r.json()),
    refetchInterval: autoRefresh ? 15 * 60 * 1000 : false,
    staleTime: 10 * 60 * 1000,
  });

  const handleRefresh = useCallback(() => {
    refetchTransports();
    setLastRefresh(new Date());
  }, [refetchTransports]);

  // Track last refresh time on successful fetch
  useEffect(() => {
    if (transports) setLastRefresh(new Date());
  }, [transports]);

  const emTransito = transports?.filter((t) => t.status === "em_transito") ?? [];
  const aguardando = transports?.filter((t) => t.status === "aguardando_saida") ?? [];

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <PageHeader title="Rotas Online" description="Transportes ativos com monitoramento de clima em tempo real" />
          <div className="flex items-center gap-1.5 text-xs text-green-600 font-medium">
            <div className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
            Live
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setAutoRefresh((v) => !v)}
            className={cn("text-xs gap-1.5", autoRefresh ? "text-green-600" : "text-muted-foreground")}
          >
            {autoRefresh ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {autoRefresh ? "Auto" : "Manual"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefetching}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isRefetching && "animate-spin")} />
            Atualizar
          </Button>
          <span className="text-xs text-muted-foreground hidden sm:block">
            Atualizado {formatDistanceToNow(lastRefresh, { addSuffix: true, locale: ptBR })}
          </span>
        </div>
      </div>

      {/* Counters */}
      <div className="flex gap-3 flex-wrap">
        <div className="flex items-center gap-2 rounded-lg border bg-card px-4 py-2.5 shadow-sm">
          <div className="h-2.5 w-2.5 rounded-full bg-green-500" />
          <span className="text-sm font-semibold">{emTransito.length}</span>
          <span className="text-sm text-muted-foreground">Em Trânsito</span>
        </div>
        <div className="flex items-center gap-2 rounded-lg border bg-card px-4 py-2.5 shadow-sm">
          <div className="h-2.5 w-2.5 rounded-full bg-blue-500" />
          <span className="text-sm font-semibold">{aguardando.length}</span>
          <span className="text-sm text-muted-foreground">Aguardando Saída</span>
        </div>
        {inmetAlerts.length > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-4 py-2.5 shadow-sm">
            <AlertTriangle className="h-3.5 w-3.5 text-orange-500" />
            <span className="text-sm font-semibold text-orange-700">{inmetAlerts.length}</span>
            <span className="text-sm text-orange-700">Alertas INMET ativos</span>
          </div>
        )}
      </div>

      {/* Loading skeleton */}
      {transportsLoading && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...Array(4)].map((_, i) => (
            <Card key={i} className="border-2">
              <CardHeader className="pb-3 pt-4 px-4">
                <div className="flex gap-2">
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-5 w-16" />
                </div>
                <Skeleton className="h-4 w-40 mt-2" />
              </CardHeader>
              <CardContent className="px-4 pb-4 gap-3 flex flex-col">
                <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
                  <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-3 w-14" />
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="h-4 w-36" />
                  </div>
                  <div className="pt-6"><Skeleton className="h-4 w-4" /></div>
                  <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-3 w-14" />
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="h-4 w-36" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!transportsLoading && (!transports || transports.length === 0) && (
        <div className="flex flex-col items-center justify-center py-20 text-center gap-3">
          <Truck className="h-12 w-12 text-muted-foreground/40" />
          <p className="text-lg font-medium text-muted-foreground">Nenhum transporte em andamento</p>
          <p className="text-sm text-muted-foreground/60">Transportes com status "Em Trânsito" ou "Aguardando Saída" aparecerão aqui.</p>
        </div>
      )}

      {/* Em Trânsito group */}
      {!transportsLoading && emTransito.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-green-500" />
            Em Trânsito ({emTransito.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {emTransito.map((t) => (
              <TransportCard key={t.id} transport={t} alerts={inmetAlerts} />
            ))}
          </div>
        </div>
      )}

      {/* Aguardando Saída group */}
      {!transportsLoading && aguardando.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-blue-500" />
            Aguardando Saída ({aguardando.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {aguardando.map((t) => (
              <TransportCard key={t.id} transport={t} alerts={inmetAlerts} />
            ))}
          </div>
        </div>
      )}

      <p className="text-xs text-muted-foreground text-center mt-2">
        Dados de clima fornecidos por{" "}
        <a href="https://open-meteo.com" target="_blank" rel="noopener noreferrer" className="underline">Open-Meteo</a>
        {" "}(Open source, sem custo) · Alertas por{" "}
        <a href="https://portal.inmet.gov.br" target="_blank" rel="noopener noreferrer" className="underline">INMET</a>
      </p>
    </div>
  );
}
