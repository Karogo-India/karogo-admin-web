import React, { useEffect, useState } from "react";
import { io } from "socket.io-client";

const API_URL = "https://karogo-backend.onrender.com";

export default function App() {
  const [connected, setConnected] = useState(false);
  const [riders, setRiders] = useState([]);
  const [livePositions, setLivePositions] = useState({});
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadInitialData() {
      try {
        const res = await fetch(`${API_URL}/api/admin/overview`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Failed to fetch overview");
        if (!active) return;

        setRiders(data.riders || []);
        setOrders(data.orders || []);

        const posMap = {};
        (data.locations || []).forEach((loc) => {
          const id = String(loc.riderId?._id || loc.riderId);
          const [lng, lat] = loc.location?.coordinates || [0, 0];
          posMap[id] = {
            riderId: id,
            name: loc.riderId?.name || `Rider ${id.slice(-4)}`,
            lat,
            lng,
            heading: 0,
            isOnline: Boolean(loc.isOnline),
            updatedAt: loc.updatedAt,
          };
        });
        setLivePositions(posMap);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitialData();

    const socket = io(API_URL, { transports: ["websocket"] });

    socket.on("connect", () => {
      setConnected(true);
      socket.emit("join:admin_fleet");
    });

    socket.on("disconnect", () => {
      setConnected(false);
    });

    socket.on("fleet:rider_moved", ({ riderId, lat, lng, heading }) => {
      const id = String(riderId);
      setLivePositions((prev) => ({
        ...prev,
        [id]: {
          ...(prev[id] || { riderId: id }),
          riderId: id,
          lat: Number(lat),
          lng: Number(lng),
          heading: Number(heading || 0),
          isOnline: true,
          updatedAt: new Date().toISOString(),
        },
      }));
    });

    socket.on("order:created", (newOrder) => {
      setOrders((prev) => [newOrder, ...prev]);
    });

    socket.on("order:accepted", ({ orderId, riderId }) => {
      setOrders((prev) =>
        prev.map((ord) =>
          String(ord._id) === String(orderId)
            ? { ...ord, status: "ACCEPTED", riderId }
            : ord
        )
      );
    });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, []);

  const handleKycAction = async (riderId, status) => {
    try {
      const res = await fetch(`${API_URL}/api/admin/riders/${riderId}/kyc`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) return;

      setRiders((prev) =>
        prev.map((r) => (String(r._id) === String(riderId) ? data.rider : r))
      );
    } catch (_err) {
      // Keep UI responsive on transient network failure
    }
  };

  const liveRiderList = Object.values(livePositions);
  const activeOrdersCount = orders.filter((o) =>
    ["SEARCHING", "ACCEPTED", "PICKED_UP", "IN_TRANSIT"].includes(o.status)
  ).length;
  const totalRevenue = orders
    .filter((o) => o.status !== "CANCELLED")
    .reduce((sum, o) => sum + Number(o.fareAmount || 0), 0);

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div>
          <h1 style={styles.title}>KargoGo Operations Admin</h1>
          <p style={styles.subtitle}>Live fleet stream, orders, and rider KYC verification</p>
        </div>
        <span
          style={{
            ...styles.badge,
            backgroundColor: connected ? "#dcfce7" : "#fee2e2",
            color: connected ? "#166534" : "#991b1b",
          }}
        >
          {connected ? "Socket Live" : "Socket Offline"}
        </span>
      </header>

      {error && <div style={styles.errorBox}>{error}</div>}
      {loading && <p style={styles.muted}>Loading fleet data...</p>}

      <section style={styles.statsGrid}>
        <div style={styles.statCard}>
          <div style={styles.statLabel}>Live Streamed Riders</div>
          <div style={styles.statValue}>{liveRiderList.length}</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statLabel}>Active Orders</div>
          <div style={styles.statValue}>{activeOrdersCount}</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statLabel}>Gross Order Value</div>
          <div style={styles.statValue}>₹{totalRevenue}</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statLabel}>Registered Riders</div>
          <div style={styles.statValue}>{riders.length}</div>
        </div>
      </section>

      <section style={styles.panel}>
        <h2 style={styles.panelTitle}>Live Rider Coordinates</h2>
        {liveRiderList.length === 0 ? (
          <p style={styles.muted}>No real-time rider pings received yet.</p>
        ) : (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Rider</th>
                  <th style={styles.th}>Latitude</th>
                  <th style={styles.th}>Longitude</th>
                  <th style={styles.th}>Heading</th>
                  <th style={styles.th}>Last Ping</th>
                </tr>
              </thead>
              <tbody>
                {liveRiderList.map((pos) => (
                  <tr key={pos.riderId}>
                    <td style={styles.td}>{pos.name || pos.riderId.slice(-6)}</td>
                    <td style={styles.td}>{Number(pos.lat).toFixed(5)}</td>
                    <td style={styles.td}>{Number(pos.lng).toFixed(5)}</td>
                    <td style={styles.td}>{Math.round(pos.heading || 0)}°</td>
                    <td style={styles.td}>
                      {pos.updatedAt ? new Date(pos.updatedAt).toLocaleTimeString() : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section style={styles.panel}>
        <h2 style={styles.panelTitle}>Recent Orders (Intracity & Intercity)</h2>
        {orders.length === 0 ? (
          <p style={styles.muted}>No orders created yet.</p>
        ) : (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Order ID</th>
                  <th style={styles.th}>Mode / Vehicle</th>
                  <th style={styles.th}>Route</th>
                  <th style={styles.th}>Distance</th>
                  <th style={styles.th}>Fare</th>
                  <th style={styles.th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord._id}>
                    <td style={styles.td}>#{String(ord._id).slice(-6)}</td>
                    <td style={styles.td}>
                      {ord.serviceType} • {ord.vehicleType}
                    </td>
                    <td style={styles.td}>
                      {ord.pickup?.address} → {ord.drop?.address}
                    </td>
                    <td style={styles.td}>{ord.distanceKm} km</td>
                    <td style={styles.td}>₹{ord.fareAmount}</td>
                    <td style={styles.td}>{ord.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section style={styles.panel}>
        <h2 style={styles.panelTitle}>Rider KYC Verification Queue</h2>
        {riders.length === 0 ? (
          <p style={styles.muted}>No riders registered yet.</p>
        ) : (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Name</th>
                  <th style={styles.th}>Phone</th>
                  <th style={styles.th}>KYC Status</th>
                  <th style={styles.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {riders.map((rider) => {
                  const kycStatus = rider.kycDocs?.status || "PENDING";
                  return (
                    <tr key={rider._id}>
                      <td style={styles.td}>{rider.name}</td>
                      <td style={styles.td}>{rider.phone}</td>
                      <td style={styles.td}>{kycStatus}</td>
                      <td style={styles.td}>
                        <button
                          style={styles.approveBtn}
                          onClick={() => handleKycAction(rider._id, "APPROVED")}
                        >
                          Approve
                        </button>
                        <button
                          style={styles.rejectBtn}
                          onClick={() => handleKycAction(rider._id, "REJECTED")}
                        >
                          Reject
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

const styles = {
  page: {
    fontFamily: "system-ui, -apple-system, sans-serif",
    backgroundColor: "#f1f5f9",
    minHeight: "100vh",
    padding: "24px",
    color: "#0f172a",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "20px",
  },
  title: { margin: 0, fontSize: "24px", fontWeight: "800" },
  subtitle: { margin: "4px 0 0", color: "#475569", fontSize: "14px" },
  badge: {
    padding: "6px 12px",
    borderRadius: "999px",
    fontWeight: "700",
    fontSize: "12px",
  },
  errorBox: {
    backgroundColor: "#fee2e2",
    color: "#991b1b",
    padding: "12px 16px",
    borderRadius: "8px",
    marginBottom: "16px",
  },
  muted: { color: "#64748b", fontSize: "14px" },
  statsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: "14px",
    marginBottom: "20px",
  },
  statCard: {
    backgroundColor: "#ffffff",
    padding: "16px",
    borderRadius: "12px",
    border: "1px solid #e2e8f0",
  },
  statLabel: { fontSize: "12px", color: "#64748b", fontWeight: "600" },
  statValue: { fontSize: "24px", fontWeight: "800", marginTop: "6px" },
  panel: {
    backgroundColor: "#ffffff",
    padding: "18px",
    borderRadius: "12px",
    border: "1px solid #e2e8f0",
    marginBottom: "20px",
  },
  panelTitle: { margin: "0 0 14px", fontSize: "18px", fontWeight: "700" },
  tableWrap: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "14px" },
  th: {
    textAlign: "left",
    padding: "10px",
    borderBottom: "2px solid #e2e8f0",
    color: "#475569",
    fontSize: "12px",
  },
  td: { padding: "10px", borderBottom: "1px solid #f1f5f9" },
  approveBtn: {
    backgroundColor: "#16a34a",
    color: "#ffffff",
    border: "none",
    padding: "6px 12px",
    borderRadius: "6px",
    fontWeight: "700",
    cursor: "pointer",
    marginRight: "8px",
  },
  rejectBtn: {
    backgroundColor: "#fee2e2",
    color: "#b91c1c",
    border: "none",
    padding: "6px 12px",
    borderRadius: "6px",
    fontWeight: "700",
    cursor: "pointer",
  },
};