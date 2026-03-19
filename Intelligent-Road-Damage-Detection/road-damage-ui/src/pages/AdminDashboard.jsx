import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";

const API_BASE_URL = "http://localhost:8000";

const STATUSES = ["Pending", "Under Review", "Repair Scheduled", "Resolved", "Rejected"];

function PriorityBadge({ priority }) {
  const map = {
    CRITICAL: { bg: "#fff0f0", color: "#c0392b", border: "#f5c6cb", label: "CRITICAL" },
    HIGH:     { bg: "#fff4ec", color: "#c0641a", border: "#ffd5b0", label: "HIGH" },
    MEDIUM:   { bg: "#fffbec", color: "#8a6200", border: "#ffe082", label: "MEDIUM" },
    LOW:      { bg: "#f0fff4", color: "#1a6e35", border: "#b7dfbf", label: "LOW" },
    CLEAR:    { bg: "#f0f4ff", color: "#1a3a6e", border: "#b0c4f5", label: "CLEAR" },
  };
  const s = map[priority] || map["LOW"];
  return (
    <span style={{
      background: s.bg, color: s.color,
      border: `1px solid ${s.border}`,
      borderRadius: "4px", padding: "0.2rem 0.55rem",
      fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.04em"
    }}>{s.label}</span>
  );
}

function StatusBadge({ status }) {
  const map = {
    "Pending":          { bg: "#f3f4f6", color: "#374151", border: "#d1d5db" },
    "Under Review":     { bg: "#dbeafe", color: "#1e40af", border: "#bfdbfe" },
    "Repair Scheduled": { bg: "#fef3c7", color: "#92400e", border: "#fde68a" },
    "Resolved":         { bg: "#dcfce7", color: "#166534", border: "#bbf7d0" },
    "Rejected":         { bg: "#fee2e2", color: "#991b1b", border: "#fecaca" },
  };
  const s = map[status] || { bg: "#f3f4f6", color: "#374151", border: "#d1d5db" };
  return (
    <span style={{
      background: s.bg, color: s.color,
      border: `1px solid ${s.border}`,
      borderRadius: "4px", padding: "0.2rem 0.55rem",
      fontSize: "0.72rem", fontWeight: 700
    }}>{status}</span>
  );
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [stats, setStats]                   = useState({ total: 0, pending: 0, under_review: 0, resolved: 0, rejected: 0 });
  const [reports, setReports]               = useState([]);
  const [loading, setLoading]               = useState(true);
  const [selectedReport, setSelectedReport] = useState(null);
  const [updateLoading, setUpdateLoading]   = useState(false);
  const [deleteLoading, setDeleteLoading]   = useState(false);
  const [newStatus, setNewStatus]           = useState("");
  const [adminNote, setAdminNote]           = useState("");
  const [filterStatus, setFilterStatus]     = useState("ALL");
  const [filterPriority, setFilterPriority] = useState("ALL");
  const [toast, setToast]                   = useState(null);
  const adminName = localStorage.getItem("adminName") || "Administrator";

  useEffect(() => { fetchData(); }, []);

  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      const [statsRes, reportsRes] = await Promise.all([
        axios.get(`${API_BASE_URL}/admin/stats`),
        axios.get(`${API_BASE_URL}/admin/reports`),
      ]);
      setStats(statsRes.data);
      setReports(reportsRes.data);
    } catch (err) {
      console.error("Error fetching admin data:", err);
      showToast("Failed to load dashboard data.", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("adminToken");
    localStorage.removeItem("adminName");
    navigate("/admin/login");
  };

  const handleOpenReport = (report) => {
    setSelectedReport(report);
    setNewStatus(report.status);
    setAdminNote(report.admin_note || "");
  };

  const handleUpdateReport = async () => {
    setUpdateLoading(true);
    try {
      await axios.patch(`${API_BASE_URL}/admin/reports/${selectedReport.report_id}`, {
        status: newStatus,
        admin_note: adminNote,
      });
      await fetchData();
      setSelectedReport(null);
      showToast("Report updated successfully.");
    } catch (err) {
      showToast("Failed to update: " + (err.response?.data?.detail || err.message), "error");
    } finally {
      setUpdateLoading(false);
    }
  };

  const handleDeleteReport = async (reportId) => {
    if (!window.confirm(`Permanently delete report ${reportId}? This cannot be undone.`)) return;
    setDeleteLoading(true);
    try {
      await axios.delete(`${API_BASE_URL}/admin/reports/${reportId}`);
      await fetchData();
      if (selectedReport?.report_id === reportId) setSelectedReport(null);
      showToast(`Report ${reportId} deleted.`);
    } catch (err) {
      showToast("Delete failed: " + (err.response?.data?.detail || err.message), "error");
    } finally {
      setDeleteLoading(false);
    }
  };

  const filteredReports = reports.filter(r => {
    const statusOk   = filterStatus   === "ALL" || r.status === filterStatus;
    const priorityOk = filterPriority === "ALL" || r.overall_priority === filterPriority;
    return statusOk && priorityOk;
  });

  const getAddress = (r) =>
    r.location?.address || (typeof r.location === "string" ? r.location : "") || "N/A";

  if (loading) {
    return (
      <div className="adm-loading-screen">
        <div className="adm-spinner"></div>
        <p>Loading Dashboard…</p>
      </div>
    );
  }

  return (
    <div className="adm-page">

      {/* ── Toast ── */}
      {toast && (
        <div className={`adm-toast ${toast.type === "error" ? "adm-toast-error" : "adm-toast-success"}`}>
          {toast.type === "error" ? "⚠ " : "✓ "}{toast.msg}
        </div>
      )}

      {/* ── Top Bar ── */}
      <div className="adm-topbar">
        <div className="adm-topbar-inner">
          <div className="adm-topbar-left">
            <div className="adm-topbar-emblem">🏛</div>
            <div>
              <div className="adm-topbar-title">Road Authority Command Centre</div>
              <div className="adm-topbar-sub">IRDDP — Administrative Portal</div>
            </div>
          </div>
          <div className="adm-topbar-right">
            <span className="adm-welcome">👤 {adminName}</span>
            <button className="adm-btn-logout" onClick={handleLogout}>Logout</button>
          </div>
        </div>
      </div>

      <div className="adm-body">

        {/* ── Stats ── */}
        <div className="adm-stats-grid">
          {[
            { icon: "📋", val: stats.total,         label: "Total Reports", accent: "var(--gov-blue)" },
            { icon: "⏳", val: stats.pending,        label: "Pending",       accent: "#b45309" },
            { icon: "🔍", val: stats.under_review,   label: "Under Review",  accent: "#1d4ed8" },
            { icon: "✅", val: stats.resolved,       label: "Resolved",      accent: "var(--green-india)" },
            { icon: "✕",  val: stats.rejected || 0,  label: "Rejected",      accent: "#c0392b" },
          ].map(({ icon, val, label, accent }) => (
            <div className="adm-stat-card" key={label}>
              <div className="adm-stat-icon">{icon}</div>
              <div className="adm-stat-val" style={{ color: accent }}>{val}</div>
              <div className="adm-stat-label">{label}</div>
            </div>
          ))}
        </div>

        {/* ── Reports Table ── */}
        <div className="adm-section">
          <div className="adm-section-header">
            <h2 className="adm-section-title">Report Management</h2>
            <div className="adm-filters">
              <select
                className="adm-filter-select"
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <select
                className="adm-filter-select"
                value={filterPriority}
                onChange={e => setFilterPriority(e.target.value)}
              >
                <option value="ALL">All Priorities</option>
                {["CRITICAL","HIGH","MEDIUM","LOW","CLEAR"].map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <button className="adm-btn-refresh" onClick={fetchData} title="Refresh">↺ Refresh</button>
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <div className="adm-empty">No reports match the selected filters.</div>
          ) : (
            <div className="adm-table-wrapper">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Report ID</th>
                    <th>Citizen</th>
                    <th>Location</th>
                    <th>Potholes</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Submitted</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReports.map(r => (
                    <tr key={r.report_id} className="adm-table-row">
                      <td className="adm-report-id">{r.report_id}</td>
                      <td>
                        <div className="adm-citizen-name">{r.citizen_name}</div>
                        <div className="adm-citizen-email">{r.citizen_email}</div>
                      </td>
                      <td className="adm-location">{getAddress(r)}</td>
                      <td className="adm-center">{r.total_potholes ?? "—"}</td>
                      <td><PriorityBadge priority={r.overall_priority} /></td>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="adm-date">
                        {r.created_at ? new Date(r.created_at).toLocaleDateString("en-IN") : "—"}
                      </td>
                      <td>
                        <div className="adm-action-btns">
                          <button
                            className="adm-btn-view"
                            onClick={() => handleOpenReport(r)}
                          >View</button>
                          <button
                            className="adm-btn-delete"
                            onClick={() => handleDeleteReport(r.report_id)}
                            disabled={deleteLoading}
                            title="Delete report"
                          >✕</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ── Modal ── */}
      {selectedReport && (
        <div className="adm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setSelectedReport(null); }}>
          <div className="adm-modal">

            {/* Modal Header */}
            <div className="adm-modal-header">
              <div>
                <h3 className="adm-modal-title">Report Detail</h3>
                <span className="adm-modal-id">{selectedReport.report_id}</span>
              </div>
              <button className="adm-modal-close" onClick={() => setSelectedReport(null)}>✕</button>
            </div>

            <div className="adm-modal-body">
              <div className="adm-modal-grid">

                {/* Left: Info + Actions */}
                <div className="adm-modal-left">

                  <div className="adm-info-block">
                    <div className="adm-info-label">Citizen Details</div>
                    <div className="adm-info-value">{selectedReport.citizen_name}</div>
                    <div className="adm-info-sub">{selectedReport.citizen_email}</div>
                    {selectedReport.citizen_phone && (
                      <div className="adm-info-sub">📞 {selectedReport.citizen_phone}</div>
                    )}
                  </div>

                  <div className="adm-info-block">
                    <div className="adm-info-label">Location</div>
                    <div className="adm-info-value">{getAddress(selectedReport)}</div>
                    {selectedReport.location?.latitude && (
                      <div className="adm-coords">
                        📍 {Number(selectedReport.location.latitude).toFixed(6)}, {Number(selectedReport.location.longitude).toFixed(6)}
                        <a
                          href={`https://www.openstreetmap.org/?mlat=${selectedReport.location.latitude}&mlon=${selectedReport.location.longitude}#map=17/${selectedReport.location.latitude}/${selectedReport.location.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="adm-map-link"
                        >View on Map ↗</a>
                      </div>
                    )}
                  </div>

                  <div className="adm-info-block">
                    <div className="adm-info-label">AI Detection Summary</div>
                    <div className="adm-findings-row">
                      <span className="adm-finding-item">
                        <span className="adm-finding-num">{selectedReport.total_potholes}</span>
                        <span className="adm-finding-key">Potholes</span>
                      </span>
                      <span className="adm-finding-item">
                        <span className="adm-finding-num">{selectedReport.worst_severity || "—"}</span>
                        <span className="adm-finding-key">Worst Severity</span>
                      </span>
                      <span className="adm-finding-item">
                        <PriorityBadge priority={selectedReport.overall_priority} />
                        <span className="adm-finding-key">Priority</span>
                      </span>
                    </div>
                  </div>

                  {/* Admin Actions */}
                  <div className="adm-action-panel">
                    <div className="adm-action-title">Update Report</div>

                    <div className="adm-form-group">
                      <label className="adm-form-label">Status</label>
                      <select
                        className="adm-form-select"
                        value={newStatus}
                        onChange={e => setNewStatus(e.target.value)}
                      >
                        {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>

                    <div className="adm-form-group">
                      <label className="adm-form-label">Admin Notes</label>
                      <textarea
                        className="adm-form-textarea"
                        value={adminNote}
                        onChange={e => setAdminNote(e.target.value)}
                        placeholder="Add internal notes about this report…"
                        rows={4}
                      />
                    </div>

                    <button
                      className="adm-btn-save"
                      onClick={handleUpdateReport}
                      disabled={updateLoading}
                    >
                      {updateLoading ? (
                        <><span className="adm-btn-spinner"></span> Saving…</>
                      ) : "✓ Save Changes"}
                    </button>
                  </div>

                </div>{/* end adm-modal-left */}

                {/* Right: Images */}
                <div className="adm-modal-right">
                  <div className="adm-info-label" style={{ marginBottom: "0.75rem" }}>
                    Analysed Images ({selectedReport.processed_image_paths?.length || 0})
                  </div>
                  <div className="adm-image-list">
                    {(selectedReport.processed_image_paths || []).length === 0 ? (
                      <div className="adm-no-images">No images available</div>
                    ) : (
                      selectedReport.processed_image_paths.map((p, i) => (
                        <div key={i} className="adm-image-item">
                          <img
                            src={`${API_BASE_URL}/${p}`}
                            alt={`Detection ${i + 1}`}
                            className="adm-detection-img"
                          />
                          <div className="adm-image-label">Image {i + 1}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

              </div>{/* end adm-modal-grid */}
            </div>{/* end adm-modal-body */}
          </div>{/* end adm-modal */}
        </div>
      )}

      <style>{`
        .adm-loading-screen {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 60vh;
          gap: 1rem;
          color: var(--gov-blue, #003366);
          font-weight: 600;
          font-family: 'Noto Sans', sans-serif;
        }
        .adm-spinner {
          width: 40px; height: 40px;
          border: 3px solid rgba(0,51,102,0.15);
          border-top-color: var(--gov-blue, #003366);
          border-radius: 50%;
          animation: admSpin 0.8s linear infinite;
        }
        @keyframes admSpin { to { transform: rotate(360deg); } }

        .adm-toast {
          position: fixed;
          top: 1.25rem; right: 1.25rem;
          padding: 0.75rem 1.25rem;
          border-radius: var(--radius, 8px);
          font-size: 0.88rem;
          font-weight: 600;
          z-index: 9999;
          box-shadow: var(--shadow-lg, 0 10px 25px rgba(0,0,0,0.15));
          animation: admFadeIn 0.3s ease;
          font-family: 'Noto Sans', sans-serif;
        }
        .adm-toast-success {
          background: var(--green-india, #138808);
          color: #fff;
          border-left: 4px solid #0d6606;
        }
        .adm-toast-error {
          background: #fff;
          color: #c0392b;
          border-left: 4px solid #c0392b;
          border: 1px solid #fecaca;
        }
        @keyframes admFadeIn { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: translateY(0); } }

        .adm-page {
          min-height: calc(100vh - 160px);
          background: var(--off-white, #F8F9FA);
          font-family: 'Noto Sans', sans-serif;
        }

        .adm-topbar {
          background: var(--gov-blue, #003366);
          border-bottom: 4px solid var(--saffron, #FF6600);
        }
        .adm-topbar-inner {
          max-width: 1280px;
          margin: 0 auto;
          padding: 1rem 2rem;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1rem;
        }
        .adm-topbar-left {
          display: flex;
          align-items: center;
          gap: 0.85rem;
        }
        .adm-topbar-emblem {
          font-size: 1.8rem;
          background: rgba(255,255,255,0.1);
          padding: 0.4rem 0.6rem;
          border-radius: var(--radius, 8px);
          border: 1px solid rgba(255,255,255,0.18);
        }
        .adm-topbar-title {
          color: #fff;
          font-size: 1.15rem;
          font-weight: 700;
          font-family: 'Noto Serif', serif;
        }
        .adm-topbar-sub {
          color: rgba(255,255,255,0.65);
          font-size: 0.78rem;
          margin-top: 0.1rem;
        }
        .adm-topbar-right {
          display: flex;
          align-items: center;
          gap: 1rem;
        }
        .adm-welcome {
          color: rgba(255,255,255,0.85);
          font-size: 0.88rem;
          font-weight: 500;
        }
        .adm-btn-logout {
          background: rgba(255,255,255,0.12);
          color: #fff;
          border: 1px solid rgba(255,255,255,0.3);
          padding: 0.45rem 1rem;
          border-radius: var(--radius, 8px);
          font-size: 0.85rem;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.2s;
          font-family: 'Noto Sans', sans-serif;
        }
        .adm-btn-logout:hover { background: rgba(255,255,255,0.22); }

        .adm-body {
          max-width: 1280px;
          margin: 0 auto;
          padding: 2rem 1.5rem 3rem;
        }

        .adm-stats-grid {
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          gap: 1rem;
          margin-bottom: 2rem;
        }
        .adm-stat-card {
          background: #fff;
          border: 1px solid var(--border, #DDE1E7);
          border-top: 3px solid var(--gov-blue, #003366);
          border-radius: var(--radius-lg, 12px);
          padding: 1.25rem 1rem;
          text-align: center;
          box-shadow: var(--shadow-sm, 0 1px 3px rgba(0,0,0,0.06));
        }
        .adm-stat-icon { font-size: 1.6rem; display: block; margin-bottom: 0.4rem; }
        .adm-stat-val { font-size: 2rem; font-weight: 800; line-height: 1; margin-bottom: 0.3rem; }
        .adm-stat-label { font-size: 0.72rem; color: #666; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600; }

        .adm-section {
          background: #fff;
          border: 1px solid var(--border, #DDE1E7);
          border-radius: var(--radius-lg, 12px);
          box-shadow: var(--shadow-sm, 0 1px 3px rgba(0,0,0,0.06));
          overflow: hidden;
        }
        .adm-section-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 1.25rem 1.5rem;
          border-bottom: 1px solid var(--border, #DDE1E7);
          background: #fafbfc;
          flex-wrap: wrap;
          gap: 0.75rem;
        }
        .adm-section-title {
          font-size: 1.05rem;
          font-weight: 700;
          color: var(--gov-blue, #003366);
          font-family: 'Noto Serif', serif;
          margin: 0;
        }
        .adm-filters { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
        .adm-filter-select {
          padding: 0.4rem 0.75rem;
          border: 1.5px solid var(--border, #DDE1E7);
          border-radius: var(--radius, 8px);
          font-size: 0.82rem;
          color: var(--text-dark, #1A1A2E);
          background: #fff;
          cursor: pointer;
          font-family: 'Noto Sans', sans-serif;
        }
        .adm-filter-select:focus { outline: none; border-color: var(--gov-blue, #003366); }
        .adm-btn-refresh {
          padding: 0.4rem 0.85rem;
          background: var(--gov-blue, #003366);
          color: #fff;
          border: none;
          border-radius: var(--radius, 8px);
          font-size: 0.82rem;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.2s;
          font-family: 'Noto Sans', sans-serif;
        }
        .adm-btn-refresh:hover { background: var(--gov-blue-dark, #002244); }
        .adm-empty { padding: 3rem; text-align: center; color: #888; font-size: 0.9rem; }

        .adm-table-wrapper { overflow-x: auto; }
        .adm-table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
        .adm-table th {
          text-align: left;
          padding: 0.75rem 1rem;
          background: #f3f5f8;
          color: #555;
          font-size: 0.75rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          border-bottom: 1px solid var(--border, #DDE1E7);
          white-space: nowrap;
        }
        .adm-table-row td { padding: 0.85rem 1rem; border-bottom: 1px solid #f0f2f5; vertical-align: middle; }
        .adm-table-row:last-child td { border-bottom: none; }
        .adm-table-row:hover td { background: #f8f9fb; }
        .adm-report-id { font-family: monospace; font-size: 0.8rem; color: var(--gov-blue, #003366); font-weight: 700; white-space: nowrap; }
        .adm-citizen-name { font-weight: 600; color: var(--text-dark, #1A1A2E); }
        .adm-citizen-email { font-size: 0.75rem; color: #777; margin-top: 2px; }
        .adm-location { font-size: 0.82rem; color: #555; max-width: 200px; }
        .adm-center { text-align: center; font-weight: 700; }
        .adm-date { font-size: 0.78rem; color: #777; white-space: nowrap; }

        .adm-action-btns { display: flex; gap: 0.4rem; }
        .adm-btn-view {
          background: var(--gov-blue, #003366);
          color: #fff;
          border: none;
          padding: 0.35rem 0.8rem;
          border-radius: var(--radius, 8px);
          font-size: 0.78rem;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.2s;
          font-family: 'Noto Sans', sans-serif;
        }
        .adm-btn-view:hover { background: var(--gov-blue-dark, #002244); }
        .adm-btn-delete {
          background: #fff0f0;
          color: #c0392b;
          border: 1px solid #fecaca;
          padding: 0.35rem 0.6rem;
          border-radius: var(--radius, 8px);
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.2s;
        }
        .adm-btn-delete:hover:not(:disabled) { background: #fecaca; }
        .adm-btn-delete:disabled { opacity: 0.5; cursor: not-allowed; }

        .adm-modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0,0,0,0.55);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
          padding: 1.5rem;
        }
        .adm-modal {
          background: #fff;
          border-radius: var(--radius-lg, 12px);
          width: 100%;
          max-width: 950px;
          max-height: 90vh;
          overflow-y: auto;
          box-shadow: 0 20px 60px rgba(0,0,0,0.25);
          border-top: 4px solid var(--gov-blue, #003366);
          display: flex;
          flex-direction: column;
        }
        .adm-modal-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          padding: 1.25rem 1.5rem;
          border-bottom: 1px solid var(--border, #DDE1E7);
          background: #fafbfc;
          position: sticky;
          top: 0;
          z-index: 10;
        }
        .adm-modal-title { font-size: 1.05rem; font-weight: 700; color: var(--gov-blue, #003366); font-family: 'Noto Serif', serif; margin: 0 0 0.2rem; }
        .adm-modal-id { font-family: monospace; font-size: 0.8rem; color: #777; background: #f0f2f5; padding: 0.15rem 0.5rem; border-radius: 4px; }
        .adm-modal-close {
          background: none;
          border: 1px solid var(--border, #DDE1E7);
          color: #555;
          width: 32px; height: 32px;
          border-radius: 50%;
          cursor: pointer;
          font-size: 0.9rem;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: background 0.2s;
          flex-shrink: 0;
        }
        .adm-modal-close:hover { background: #f0f2f5; }
        .adm-modal-body { padding: 1.5rem; }
        .adm-modal-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; }

        .adm-info-block {
          background: #f8f9fb;
          border: 1px solid var(--border, #DDE1E7);
          border-radius: var(--radius, 8px);
          padding: 1rem 1.1rem;
          margin-bottom: 0.85rem;
        }
        .adm-info-label { font-size: 0.72rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--saffron, #FF6600); margin-bottom: 0.4rem; }
        .adm-info-value { font-size: 0.95rem; font-weight: 600; color: var(--text-dark, #1A1A2E); }
        .adm-info-sub { font-size: 0.82rem; color: #666; margin-top: 0.2rem; }
        .adm-coords { font-size: 0.78rem; color: #666; margin-top: 0.4rem; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
        .adm-map-link { color: var(--gov-blue, #003366); text-decoration: underline; font-weight: 600; }

        .adm-findings-row { display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 0.5rem; }
        .adm-finding-item { display: flex; flex-direction: column; align-items: center; gap: 0.25rem; }
        .adm-finding-num { font-size: 1.1rem; font-weight: 800; color: var(--gov-blue, #003366); }
        .adm-finding-key { font-size: 0.7rem; color: #888; text-transform: uppercase; letter-spacing: 0.04em; }

        .adm-action-panel {
          background: #f0f4ff;
          border: 1px solid #c7d7f5;
          border-left: 4px solid var(--gov-blue, #003366);
          border-radius: var(--radius, 8px);
          padding: 1.1rem 1.25rem;
        }
        .adm-action-title { font-size: 0.78rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--gov-blue, #003366); margin-bottom: 0.85rem; }
        .adm-form-group { margin-bottom: 0.85rem; }
        .adm-form-label { display: block; font-size: 0.78rem; font-weight: 700; color: #444; margin-bottom: 0.35rem; text-transform: uppercase; letter-spacing: 0.03em; }
        .adm-form-select, .adm-form-textarea {
          width: 100%;
          padding: 0.6rem 0.75rem;
          border: 1.5px solid var(--border, #DDE1E7);
          border-radius: var(--radius, 8px);
          font-size: 0.88rem;
          font-family: 'Noto Sans', sans-serif;
          color: var(--text-dark, #1A1A2E);
          background: #fff;
          box-sizing: border-box;
          transition: border-color 0.2s;
        }
        .adm-form-select:focus, .adm-form-textarea:focus { outline: none; border-color: var(--gov-blue, #003366); }
        .adm-form-textarea { resize: vertical; }
        .adm-btn-save {
          width: 100%;
          padding: 0.75rem 1rem;
          background: var(--green-india, #138808);
          color: #fff;
          border: none;
          border-radius: var(--radius, 8px);
          font-size: 0.92rem;
          font-weight: 700;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.4rem;
          transition: background 0.2s;
          font-family: 'Noto Sans', sans-serif;
          margin-top: 0.25rem;
        }
        .adm-btn-save:hover:not(:disabled) { background: #0d6606; }
        .adm-btn-save:disabled { opacity: 0.65; cursor: not-allowed; }
        .adm-btn-spinner {
          width: 14px; height: 14px;
          border: 2px solid rgba(255,255,255,0.4);
          border-top-color: #fff;
          border-radius: 50%;
          animation: admSpin 0.7s linear infinite;
          display: inline-block;
        }

        .adm-modal-right { border-left: 1px solid var(--border, #DDE1E7); padding-left: 1.5rem; }
        .adm-image-list { display: flex; flex-direction: column; gap: 0.85rem; max-height: 520px; overflow-y: auto; padding-right: 0.25rem; }
        .adm-image-item { border: 1px solid var(--border, #DDE1E7); border-radius: var(--radius, 8px); overflow: hidden; }
        .adm-detection-img { width: 100%; display: block; }
        .adm-image-label { font-size: 0.72rem; color: #777; text-align: center; padding: 0.3rem; background: #f8f9fb; border-top: 1px solid var(--border, #DDE1E7); }
        .adm-no-images { padding: 2rem; text-align: center; color: #aaa; font-size: 0.85rem; border: 1px dashed var(--border, #DDE1E7); border-radius: var(--radius, 8px); }

        @media (max-width: 1024px) {
          .adm-stats-grid { grid-template-columns: repeat(3, 1fr); }
          .adm-modal-grid { grid-template-columns: 1fr; }
          .adm-modal-right { border-left: none; border-top: 1px solid var(--border, #DDE1E7); padding-left: 0; padding-top: 1.25rem; }
        }
        @media (max-width: 768px) {
          .adm-topbar-inner { padding: 0.85rem 1rem; }
          .adm-topbar-title { font-size: 0.95rem; }
          .adm-body { padding: 1.25rem 1rem 2rem; }
          .adm-stats-grid { grid-template-columns: repeat(2, 1fr); }
          .adm-section-header { flex-direction: column; align-items: flex-start; }
        }
        @media (max-width: 480px) {
          .adm-stats-grid { grid-template-columns: 1fr 1fr; }
          .adm-modal-overlay { padding: 0.5rem; }
          .adm-modal { max-height: 95vh; }
          .adm-modal-body { padding: 1rem; }
        }
      `}</style>
    </div>
  );
}