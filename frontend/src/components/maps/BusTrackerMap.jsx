import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader } from '@googlemaps/js-api-loader';
import L from 'leaflet';
import { Crosshair, Info, Layers, ZoomIn, ZoomOut } from 'lucide-react';

const GOOGLE_MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const DEFAULT_CENTER = { lat: 15.832, lng: 74.515 };

function getBusMarkerColor(bus) {
  const op = bus.operationalStatus || 'On Time';
  if (op === 'Emergency' || op === 'Breakdown' || bus.tripStatus === 'Breakdown') return '#EF4444'; // Red
  if (op === 'Delayed') return '#F59E0B'; // Orange
  if (op === 'On Time' && bus.tripStatus === 'Active') return '#10B981'; // Green
  if (bus.tripStatus === 'Active') return '#2563EB'; // Blue
  return '#64748B'; // Inactive slate
}

function getBusSvgDataUrl(color, label) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="120" height="44" viewBox="0 0 120 44">
      <rect x="2" y="6" width="32" height="32" rx="10" fill="${color}" stroke="#ffffff" stroke-width="2.5"/>
      <path d="M11 16h14v9H11z M13 28a1.5 1.5 0 1 0 0 .01 M23 28a1.5 1.5 0 1 0 0 .01" stroke="#ffffff" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <rect x="37" y="10" width="80" height="24" rx="8" fill="#0F172A" fill-opacity="0.88"/>
      <text x="77" y="26" font-family="Inter,Arial,sans-serif" font-size="11" font-weight="700" fill="#ffffff" text-anchor="middle">${label}</text>
    </svg>
  `.trim();
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export default function BusTrackerMap({
  buses = [],
  routes = [],
  stops = [],
  focusedBusId = null,
  selectedStopId = null,
  driverLocation = null,
  deviationPoints = [],
  onSelectBus = null,
  onSelectStop = null,
  heightClass = 'h-[52vh] min-h-[300px] max-h-[460px] md:h-[480px] md:max-h-none',
}) {
  const mapContainerRef = useRef(null);
  const googleMapRef = useRef(null);
  const googleMarkersRef = useRef([]);
  const googlePolylinesRef = useRef([]);
  const leafletMapRef = useRef(null);
  const leafletLayerGroupRef = useRef(null);

  const [mapMode, setMapMode] = useState(GOOGLE_MAPS_KEY ? 'google' : 'dev_leaflet');
  const [googleError, setGoogleError] = useState('');
  const [showAllRoutes, setShowAllRoutes] = useState(true);

  const focusedBus = useMemo(
    () => buses.find((b) => (b.busId || b.id) === focusedBusId) || null,
    [buses, focusedBusId]
  );

  const targetCenter = useMemo(() => {
    if (focusedBus?.liveLocation?.lat && focusedBus?.liveLocation?.lng) {
      return { lat: focusedBus.liveLocation.lat, lng: focusedBus.liveLocation.lng };
    }
    if (driverLocation?.lat && driverLocation?.lng) {
      return { lat: driverLocation.lat, lng: driverLocation.lng };
    }
    const firstActive = buses.find((b) => b.liveLocation?.lat && b.liveLocation?.lng);
    if (firstActive) {
      return { lat: firstActive.liveLocation.lat, lng: firstActive.liveLocation.lng };
    }
    return DEFAULT_CENTER;
  }, [focusedBus, driverLocation, buses]);

  // ==================== GOOGLE MAPS JAVASCRIPT API MODE ====================
  useEffect(() => {
    if (mapMode !== 'google' || !GOOGLE_MAPS_KEY || !mapContainerRef.current) return undefined;

    let cancelled = false;
    const loader = new Loader({
      apiKey: GOOGLE_MAPS_KEY,
      version: 'weekly',
      libraries: ['places', 'geometry'],
    });

    loader
      .load()
      .then((google) => {
        if (cancelled || !mapContainerRef.current) return;
        if (!googleMapRef.current) {
          googleMapRef.current = new google.maps.Map(mapContainerRef.current, {
            center: targetCenter,
            zoom: 13,
            disableDefaultUI: false,
            mapTypeControl: false,
            streetViewControl: false,
          });
        }

        const map = googleMapRef.current;

        // Clear old markers & polylines
        googleMarkersRef.current.forEach((m) => m.setMap(null));
        googleMarkersRef.current = [];
        googlePolylinesRef.current.forEach((p) => p.setMap(null));
        googlePolylinesRef.current = [];

        // Draw routes
        const activeRoutes = showAllRoutes
          ? routes
          : routes.filter((r) => r.id === focusedBus?.route?.id || r.id === focusedBus?.assignedRouteId);

        activeRoutes.forEach((route) => {
          const isFocusedRoute =
            route.id === focusedBus?.route?.id || route.id === focusedBus?.assignedRouteId;
          const pts = route.polylinePoints?.length
            ? route.polylinePoints
            : (route.stops || []).map((s) => ({ lat: s.lat, lng: s.lng }));

          if (pts.length >= 2) {
            const poly = new google.maps.Polyline({
              path: pts,
              geodesic: true,
              strokeColor: isFocusedRoute ? '#1D4ED8' : '#94A3B8',
              strokeOpacity: isFocusedRoute ? 0.92 : 0.45,
              strokeWeight: isFocusedRoute ? 5 : 3,
              map,
            });
            googlePolylinesRef.current.push(poly);

            // Road-snapped Directions API overlay for focused route
            if (isFocusedRoute && pts.length >= 2 && pts.length <= 10) {
              const directionsService = new google.maps.DirectionsService();
              const renderer = new google.maps.DirectionsRenderer({
                map,
                suppressMarkers: true,
                preserveViewport: true,
                polylineOptions: {
                  strokeColor: '#2563EB',
                  strokeWeight: 5,
                  strokeOpacity: 0.85,
                },
              });
              directionsService.route(
                {
                  origin: pts[0],
                  destination: pts[pts.length - 1],
                  waypoints: pts.slice(1, -1).map((p) => ({ location: p, stopover: true })),
                  travelMode: google.maps.TravelMode.DRIVING,
                },
                (result, status) => {
                  if (status === 'OK' && !cancelled) {
                    poly.setMap(null);
                    renderer.setDirections(result);
                    googlePolylinesRef.current.push(renderer);
                  }
                }
              );
            }
          }
        });

        // Draw bus stops
        stops.forEach((stop) => {
          const isSelected = stop.id === selectedStopId;
          const marker = new google.maps.Marker({
            position: { lat: stop.lat, lng: stop.lng },
            map,
            title: `${stop.name} (${stop.landmark || 'Bus Stop'})`,
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: isSelected ? 9 : 6,
              fillColor: isSelected ? '#10B981' : '#FFFFFF',
              fillOpacity: 1,
              strokeColor: isSelected ? '#065F46' : '#1E40AF',
              strokeWeight: 3,
            },
          });
          marker.addListener('click', () => onSelectStop?.(stop));
          googleMarkersRef.current.push(marker);
        });

        // Draw buses
        buses.forEach((bus) => {
          const loc = bus.liveLocation;
          if (!loc?.lat || !loc?.lng) return;
          const color = getBusMarkerColor(bus);
          const marker = new google.maps.Marker({
            position: { lat: loc.lat, lng: loc.lng },
            map,
            title: `${bus.busNumber} - ${bus.operationalStatus}`,
            icon: {
              url: getBusSvgDataUrl(color, bus.busNumber),
              scaledSize: new google.maps.Size(120, 44),
              anchor: new google.maps.Point(18, 22),
            },
          });
          marker.addListener('click', () => onSelectBus?.(bus));
          googleMarkersRef.current.push(marker);
        });

        // Draw driver self location if provided
        if (driverLocation?.lat && driverLocation?.lng) {
          const dMarker = new google.maps.Marker({
            position: { lat: driverLocation.lat, lng: driverLocation.lng },
            map,
            title: 'Your Device GPS Location',
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 8,
              fillColor: '#2563EB',
              fillOpacity: 0.9,
              strokeColor: '#FFFFFF',
              strokeWeight: 3,
            },
          });
          googleMarkersRef.current.push(dMarker);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setGoogleError(err.message || 'Failed to load Google Maps API');
          setMapMode('dev_leaflet');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mapMode, buses, routes, stops, focusedBus, selectedStopId, driverLocation, showAllRoutes]);

  // Smooth pan when focused bus changes in Google Maps
  useEffect(() => {
    if (mapMode === 'google' && googleMapRef.current && focusedBus?.liveLocation?.lat) {
      googleMapRef.current.panTo({
        lat: focusedBus.liveLocation.lat,
        lng: focusedBus.liveLocation.lng,
      });
      googleMapRef.current.setZoom(14);
    }
  }, [focusedBusId, mapMode]);

  // ==================== INTERACTIVE LEAFLET DEV MAP FALLBACK ====================
  useEffect(() => {
    if (mapMode !== 'dev_leaflet' || !mapContainerRef.current) return undefined;

    if (!leafletMapRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [targetCenter.lat, targetCenter.lng],
        zoom: 13,
        zoomControl: false,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      leafletLayerGroupRef.current = L.layerGroup().addTo(map);
      leafletMapRef.current = map;
    }

    const map = leafletMapRef.current;
    const group = leafletLayerGroupRef.current;
    group.clearLayers();

    const activeRoutes = showAllRoutes
      ? routes
      : routes.filter((r) => r.id === focusedBus?.route?.id || r.id === focusedBus?.assignedRouteId);

    activeRoutes.forEach((route) => {
      const isFocused = route.id === focusedBus?.route?.id || route.id === focusedBus?.assignedRouteId;
      const pts = route.polylinePoints?.length
        ? route.polylinePoints
        : (route.stops || []).map((s) => ({ lat: s.lat, lng: s.lng }));
      if (pts.length >= 2) {
        L.polyline(
          pts.map((p) => [p.lat, p.lng]),
          {
            color: isFocused ? '#1D4ED8' : '#64748B',
            weight: isFocused ? 5 : 3,
            opacity: isFocused ? 0.9 : 0.45,
            dashArray: isFocused ? null : '6 6',
          }
        )
          .bindPopup(`<strong>${route.code}: ${route.name}</strong>`)
          .addTo(group);
      }
    });

    stops.forEach((stop) => {
      const isSelected = stop.id === selectedStopId;
      const stopIcon = L.divIcon({
        className: 'campusride-stop-marker',
        html: `<div style="width:${isSelected ? 18 : 13}px;height:${
          isSelected ? 18 : 13
        }px;border-radius:9999px;background:${isSelected ? '#10B981' : '#FFFFFF'};border:3px solid ${
          isSelected ? '#065F46' : '#1E40AF'
        };box-shadow:0 2px 6px rgba(0,0,0,0.28);"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });

      const marker = L.marker([stop.lat, stop.lng], { icon: stopIcon }).addTo(group);
      marker.bindPopup(
        `<div style="font-family:Inter,sans-serif;min-width:140px;">
          <div style="font-weight:700;font-size:13px;">${stop.name}</div>
          <div style="font-size:11px;color:#475569;">${stop.landmark || 'Campus Bus Stop'}</div>
        </div>`
      );
      marker.on('click', () => onSelectStop?.(stop));
    });

    buses.forEach((bus) => {
      const loc = bus.liveLocation;
      if (!loc?.lat || !loc?.lng) return;
      const color = getBusMarkerColor(bus);
      const isFocused = (bus.busId || bus.id) === focusedBusId;

      const busIcon = L.divIcon({
        className: 'campusride-bus-marker',
        html: `
          <div style="display:flex;align-items:center;gap:6px;transform:translate(-14px,-16px);">
            <div style="width:30px;height:30px;border-radius:10px;background:${color};border:2.5px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:12px;">
              🚌
            </div>
            <div style="background:${
              isFocused ? '#1E3A8A' : 'rgba(15,23,42,0.88)'
            };color:#fff;padding:3px 8px;border-radius:8px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.2);">
              ${bus.busNumber}
            </div>
          </div>
        `,
        iconSize: [120, 34],
      });

      const marker = L.marker([loc.lat, loc.lng], { icon: busIcon }).addTo(group);
      marker.bindPopup(
        `<div style="font-family:Inter,sans-serif;min-width:170px;">
          <div style="font-weight:700;font-size:13px;">${bus.busNumber}</div>
          <div style="font-size:12px;margin-top:2px;">Status: <strong>${bus.operationalStatus}</strong></div>
          <div style="font-size:12px;">Next Stop: <strong>${bus.nextStopName || 'Campus'}</strong></div>
          <div style="font-size:11px;color:#64748B;margin-top:2px;">${bus.freshness?.statusMessage || ''}</div>
        </div>`
      );
      marker.on('click', () => onSelectBus?.(bus));
    });

    // Deviation markers
    deviationPoints.forEach((dev) => {
      if (!dev.lat || !dev.lng) return;
      L.circleMarker([dev.lat, dev.lng], {
        radius: 10,
        color: '#EF4444',
        fillColor: '#FCA5A5',
        fillOpacity: 0.7,
      })
        .bindPopup(`<strong>Route Deviation: ${dev.busNumber}</strong><br/>${dev.distanceFromRouteMeters}m off route`)
        .addTo(group);
    });

    if (driverLocation?.lat && driverLocation?.lng) {
      L.circleMarker([driverLocation.lat, driverLocation.lng], {
        radius: 8,
        color: '#FFFFFF',
        weight: 3,
        fillColor: '#2563EB',
        fillOpacity: 1,
      })
        .bindPopup('Your Current Device GPS Location')
        .addTo(group);
    }

    return undefined;
  }, [mapMode, buses, routes, stops, focusedBusId, selectedStopId, driverLocation, deviationPoints, showAllRoutes]);

  // Pan Leaflet map when focusedBusId changes
  useEffect(() => {
    if (mapMode === 'dev_leaflet' && leafletMapRef.current && focusedBus?.liveLocation?.lat) {
      leafletMapRef.current.flyTo([focusedBus.liveLocation.lat, focusedBus.liveLocation.lng], 14, {
        duration: 0.6,
      });
    }
  }, [focusedBusId, mapMode]);

  // Cleanup Leaflet instance on unmount
  useEffect(() => {
    return () => {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
    };
  }, []);

  const handleZoomIn = () => {
    if (mapMode === 'google' && googleMapRef.current) {
      googleMapRef.current.setZoom((googleMapRef.current.getZoom() || 13) + 1);
    } else if (leafletMapRef.current) {
      leafletMapRef.current.zoomIn();
    }
  };

  const handleZoomOut = () => {
    if (mapMode === 'google' && googleMapRef.current) {
      googleMapRef.current.setZoom((googleMapRef.current.getZoom() || 13) - 1);
    } else if (leafletMapRef.current) {
      leafletMapRef.current.zoomOut();
    }
  };

  const handleRecenter = () => {
    if (mapMode === 'google' && googleMapRef.current) {
      googleMapRef.current.panTo(targetCenter);
      googleMapRef.current.setZoom(13);
    } else if (leafletMapRef.current) {
      leafletMapRef.current.flyTo([targetCenter.lat, targetCenter.lng], 13, { duration: 0.5 });
    }
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
      {!GOOGLE_MAPS_KEY || googleError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/50 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              {googleError
                ? `Google Maps fallback active (${googleError}).`
                : 'Google Maps API key not configured (VITE_GOOGLE_MAPS_API_KEY). Running interactive OpenStreetMap development map.'}
            </span>
          </div>
          <span className="rounded-md bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-900 dark:text-amber-100">
            Dev Map Mode
          </span>
        </div>
      ) : null}

      <div ref={mapContainerRef} className={`w-full ${heightClass} z-0 bg-slate-100 dark:bg-slate-900`} />

      {/* Map Navigation & Layer Controls */}
      <div className="absolute right-3 top-14 z-[400] flex flex-col gap-1.5">
        <button
          type="button"
          onClick={handleZoomIn}
          title="Zoom In"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-slate-700 shadow-md backdrop-blur hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          title="Zoom Out"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-slate-700 shadow-md backdrop-blur hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleRecenter}
          title="Recenter Map"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-brand-600 shadow-md backdrop-blur hover:bg-brand-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-brand-400"
        >
          <Crosshair className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setShowAllRoutes((v) => !v)}
          title={showAllRoutes ? 'Highlight Selected Route Only' : 'Show All Routes'}
          className={`flex h-9 w-9 items-center justify-center rounded-xl border shadow-md backdrop-blur ${
            showAllRoutes
              ? 'border-brand-200 bg-brand-600 text-white'
              : 'border-slate-200 bg-white/95 text-slate-700 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200'
          }`}
        >
          <Layers className="h-4 w-4" />
        </button>
      </div>

      {/* Marker Color Legend */}
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white/95 px-3.5 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> On Time
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Active
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Delayed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Breakdown / SOS
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-brand-700 bg-white" /> Bus Stop
        </span>
      </div>
    </div>
  );
}
