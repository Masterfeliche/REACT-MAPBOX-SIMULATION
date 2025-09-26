// App.tsx
import React, { useRef, useEffect, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import * as turf from "@turf/turf";
import "./App.css";

mapboxgl.accessToken = "WEKA TOKEN YAKO";
// ❗ In production don't expose the token in client; use a server-side proxy or public token with limited scopes.

export default function App() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const movingMarkerRef = useRef<mapboxgl.Marker | null>(null);
  const routeSourceId = "route-source";

  const [originText, setOriginText] = useState("Dar es Salaam");
  const [destinationText, setDestinationText] = useState("Dodoma");
  const [center, setCenter] = useState<[number, number]>([39.2083, -6.7924]); // default center
  const [zoom] = useState<number>(6);

  // simulation controls
  const [stepKm, setStepKm] = useState<number>(2); // move 2 km per step
  const [stepMs, setStepMs] = useState<number>(50000); // 50 seconds
  const intervalRef = useRef<number | null>(null);

  // route & progress
  const routeLineRef = useRef<turf.helpers.LineString | null>(null); // GeoJSON LineString
  const totalRouteKmRef = useRef<number>(0);
  const progressedKmRef = useRef<number>(0);

  // UI state
  const [isRunning, setIsRunning] = useState(false);
  const [status, setStatus] = useState<string>("Idle");

  // initialize map
  useEffect(() => {
    if (mapRef.current) return;
    mapRef.current = new mapboxgl.Map({
      container: mapContainerRef.current as HTMLElement,
      style: "mapbox://styles/mapbox/streets-v11",
      center,
      zoom,
    });

    // add a source placeholder for route
    mapRef.current.on("load", () => {
      if (!mapRef.current!.getSource(routeSourceId)) {
        mapRef.current!.addSource(routeSourceId, {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        mapRef.current!.addLayer({
          id: "route-line",
          type: "line",
          source: routeSourceId,
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#1f78b4", "line-width": 6, "line-opacity": 0.8 },
        });
      }
    });

    // cleanup
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [center, zoom]);

  // helper: geocode a place name -> [lng, lat]
  async function geocode(place: string) {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
      place
    )}.json?limit=1&access_token=${mapboxgl.accessToken}`;
    const res = await fetch(url);
    const data = await res.json();
    if (!data || !data.features || data.features.length === 0) {
      throw new Error("Place not found: " + place);
    }
    return data.features[0].geometry.coordinates as [number, number];
  }

  // helper: get directions route between two coordinates (returns GeoJSON LineString coordinates)
  async function getRouteGeoJSON(origin: [number, number], destination: [number, number]) {
    // Mapbox Directions API: driving profile used; change profile as needed
    const coords = `${origin[0]},${origin[1]};${destination[0]},${destination[1]}`;
    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coords}?geometries=geojson&overview=full&access_token=${mapboxgl.accessToken}`;
    const res = await fetch(url);
    const json = await res.json();
    if (!json.routes || json.routes.length === 0) {
      throw new Error("No route found");
    }
    // take first route
    const route = json.routes[0];
    const lineCoords = route.geometry.coordinates as number[][];
    return {
      type: "LineString",
      coordinates: lineCoords,
    } as turf.helpers.LineString;
  }

  // draw route on map
  function drawRouteOnMap(line: turf.helpers.LineString) {
    if (!mapRef.current?.getSource(routeSourceId)) return;
    const routeGeoJson = {
      type: "Feature",
      properties: {},
      geometry: line,
    };
    (mapRef.current.getSource(routeSourceId) as mapboxgl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [routeGeoJson],
    });
    // fit to route
    const bounds = line.coordinates.reduce((b, coord) => b.extend(coord as [number, number]), new mapboxgl.LngLatBounds(line.coordinates[0] as [number, number], line.coordinates[0] as [number, number]));
    mapRef.current.fitBounds(bounds, { padding: 60 });
  }

  // place destination marker (fixed) and origin/moving marker
  function placeMarkers(origin: [number, number], destination: [number, number]) {
    // destination marker (fixed)
    new mapboxgl.Marker({ color: "red" })
      .setLngLat(destination)
      .setPopup(new mapboxgl.Popup().setText("Destination: " + destinationText))
      .addTo(mapRef.current!);

    // origin / moving marker: reuse if exists
    if (movingMarkerRef.current) {
      movingMarkerRef.current.setLngLat(origin);
    } else {
      movingMarkerRef.current = new mapboxgl.Marker({ color: "green" })
        .setLngLat(origin)
        .setPopup(new mapboxgl.Popup().setText("Current location"))
        .addTo(mapRef.current!);
    }
  }

  // start simulation: geocode, get route, then move marker by stepKm every stepMs
  async function startSimulation() {
    if (isRunning) return;
    try {
      setStatus("Geocoding...");
      const originCoords = await geocode(originText);
      setStatus("Getting route...");
      const destCoords = await geocode(destinationText);

      // get route
      const line = await getRouteGeoJSON(originCoords, destCoords);
      routeLineRef.current = line;

      // compute total route length (km)
      const lineFeature = turf.lineString(line.coordinates);
      const totalKm = turf.length(lineFeature, { units: "kilometers" });
      totalRouteKmRef.current = totalKm;
      progressedKmRef.current = 0;

      // draw and place markers
      drawRouteOnMap(line);
      placeMarkers(originCoords, destCoords);

      // center to origin
      mapRef.current!.flyTo({ center: originCoords, zoom: 10 });

      setStatus(`Route ready: ${totalKm.toFixed(2)} km`);

      // start interval movement
      setIsRunning(true);
      intervalRef.current = window.setInterval(() => {
        stepAlongRoute();
      }, stepMs);
    } catch (err: any) {
      console.error(err);
      setStatus("Error: " + (err.message || err));
      setIsRunning(false);
    }
  }

  // stop simulation
  function stopSimulation() {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsRunning(false);
    setStatus("Stopped");
  }

  // advance marker by stepKm along route
  function stepAlongRoute() {
    if (!routeLineRef.current || !movingMarkerRef.current) {
      setStatus("No route or marker available");
      stopSimulation();
      return;
    }

    const step = stepKm; // km
    const newKm = progressedKmRef.current + step;
    progressedKmRef.current = Math.min(newKm, totalRouteKmRef.current);

    const lineFeature = turf.lineString(routeLineRef.current.coordinates);
    // turf.along returns a Point at distance in kilometers
    const pt = turf.along(lineFeature, progressedKmRef.current, { units: "kilometers" });
    const coords = pt.geometry.coordinates as [number, number];

    // move marker
    movingMarkerRef.current.setLngLat(coords);
    // optionally update popup text
    movingMarkerRef.current.setPopup(new mapboxgl.Popup().setText(`Progress: ${progressedKmRef.current.toFixed(2)} / ${totalRouteKmRef.current.toFixed(2)} km`));

    // optionally keep map centered on mover
    mapRef.current!.easeTo({ center: coords });

    setStatus(`Moved ${step} km — now at ${progressedKmRef.current.toFixed(2)} / ${totalRouteKmRef.current.toFixed(2)} km`);

    // check if reached destination
    if (progressedKmRef.current >= totalRouteKmRef.current - 0.0001) {
      setStatus("Arrived at destination!");
      stopSimulation();
    }
  }

  // UI / form handlers
  return (
    <div style={{ display: "flex", height: "100vh", gap: 12 }}>
      <div style={{ width: 360, padding: 12, boxSizing: "border-box", overflowY: "auto", background: "#f4f6f8" }}>
        <h2>Route Tracker Simulator</h2>

        <label>
          Origin:
          <input style={{ width: "100%" }} value={originText} onChange={(e) => setOriginText(e.target.value)} />
        </label>

        <label>
          Destination:
          <input style={{ width: "100%" }} value={destinationText} onChange={(e) => setDestinationText(e.target.value)} />
        </label>

        <div style={{ marginTop: 10 }}>
          <label>
            Step distance (km):
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={stepKm}
              onChange={(e) => setStepKm(Number(e.target.value))}
            />
          </label>
        </div>

        <div>
          <label>
            Step interval (ms):
            <input type="number" min={1000} step={1000} value={stepMs} onChange={(e) => setStepMs(Number(e.target.value))} />
            <div style={{ fontSize: 12, color: "#666" }}>Example: 50000 = 50 seconds</div>
          </label>
        </div>

        <div style={{ marginTop: 10 }}>
          <button onClick={startSimulation} disabled={isRunning} style={{ marginRight: 8 }}>
            Start
          </button>
          <button onClick={stopSimulation} disabled={!isRunning}>
            Stop
          </button>
        </div>

        <div style={{ marginTop: 12 }}>
          <strong>Status:</strong>
          <div>{status}</div>
        </div>

        <div style={{ marginTop: 12, fontSize: 13, color: "#444" }}>
          Notes:
          <ul>
            <li>Destination remains fixed once you start.</li>
            <li>Mapbox Geocoding and Directions APIs are used.</li>
            <li>Token is public here for demo; use server proxy for production.</li>
          </ul>
        </div>
      </div>

      <div style={{ flex: 1, position: "relative" }}>
        <div ref={mapContainerRef} style={{ position: "absolute", top: 0, bottom: 0, right: 0, left: 0 }} />
      </div>
    </div>
  );
}
