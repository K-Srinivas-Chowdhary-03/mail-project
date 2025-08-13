import React, { useEffect, useState } from "react";
import "./App.css";

const BACKEND_URL = "http://localhost:5000";

export default function App() {
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState({ bills: [], jobs: [], others: [], counts: {} });
  const [activeTab, setActiveTab] = useState("bills");
  const [error, setError] = useState("");

  const startLogin = async () => {
    const res = await fetch(`${BACKEND_URL}/auth`);
    const { url } = await res.json();
    window.location.href = url;
  };

  const loadDashboard = async () => {
    try {
      setLoading(true);
      setError("");
      const res = await fetch(
        `${BACKEND_URL}/dashboard-data?token=${encodeURIComponent(token)}`
      );
      if (!res.ok) throw new Error("Failed to load data");
      const json = await res.json();
      setData(json);
    } catch (e) {
      setError(e.message || "Error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("token");
    if (t) {
      setToken(t);
      // Auto load once user comes back from OAuth
      loadDashboardWithToken(t);
    }
    async function loadDashboardWithToken(tok) {
      try {
        setLoading(true);
        const res = await fetch(
          `${BACKEND_URL}/dashboard-data?token=${encodeURIComponent(tok)}`
        );
        const json = await res.json();
        setData(json);
      } catch (e) {
        setError("Failed to load dashboard");
      } finally {
        setLoading(false);
      }
    }
  }, []);

  const renderList = (items, isBill) => {
    if (!items || items.length === 0) return <p className="muted">No emails found.</p>;
    return (
      <div className="list">
        {items.map((m) => (
          <div key={m.id} className="card">
            <div className="subject">{m.subject}</div>
            <div className="meta">
              <span>{m.from}</span>
              <span>•</span>
              <span>{new Date(m.date).toLocaleString()}</span>
            </div>
            <div className="snippet">{m.snippet}</div>
            {isBill && (
              <div className="bill-meta">
                <div><strong>Amount Due:</strong> {m.amountDue}</div>
                <div><strong>Due Date:</strong> {m.dueDate}</div>
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="page">
      <header>
        <h1>Important Mail Dashboard</h1>
        {!token ? (
          <button className="primary" onClick={startLogin}>Login with Gmail</button>
        ) : (
          <button className="secondary" onClick={loadDashboard} disabled={loading}>
            {loading ? "Loading..." : "Refresh"}
          </button>
        )}
      </header>

      {error && <div className="error">{error}</div>}

      {token && (
        <>
          <div className="tabs">
            <button
              className={activeTab === "bills" ? "tab active" : "tab"}
              onClick={() => setActiveTab("bills")}
            >
              📄 Bills ({data.counts?.bills ?? 0})
            </button>
            <button
              className={activeTab === "jobs" ? "tab active" : "tab"}
              onClick={() => setActiveTab("jobs")}
            >
              💼 Job Offers ({data.counts?.jobs ?? 0})
            </button>
            <button
              className={activeTab === "others" ? "tab active" : "tab"}
              onClick={() => setActiveTab("others")}
            >
              📢 Other Important ({data.counts?.others ?? 0})
            </button>
          </div>

          <main>
            {activeTab === "bills" && renderList(data.bills, true)}
            {activeTab === "jobs" && renderList(data.jobs, false)}
            {activeTab === "others" && renderList(data.others, false)}
          </main>
        </>
      )}

      {!token && (
        <main>
          <p className="muted">
            Sign in with Gmail to see unread **Bills**, **Job Offers**, and **Other Important** emails,
            filtered by company domains.
          </p>
        </main>
      )}

      <footer>
        <span>Locally running demo • Your data stays in your browser/session.</span>
      </footer>
    </div>
  );
}
