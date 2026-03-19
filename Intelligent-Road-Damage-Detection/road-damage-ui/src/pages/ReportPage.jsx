import { useState } from "react";
import axios from "axios";

const API_BASE = "http://localhost:8000";

const PRIORITY_CONFIG = {
  LOW:      { color: "#1a6e35", bg: "#f0fff4", border: "#b7dfbf", icon: "👁️" },
  MEDIUM:   { color: "#8a6200", bg: "#fffbec", border: "#ffe082", icon: "🔧" },
  HIGH:     { color: "#c0641a", bg: "#fff4ec", border: "#ffd5b0", icon: "⚠️" },
  CRITICAL: { color: "#c0392b", bg: "#fff0f0", border: "#f5c6cb", icon: "🚨" },
  CLEAR:    { color: "#1a3a6e", bg: "#f0f4ff", border: "#b0c4f5", icon: "✅" },
};

const STATUS_STEPS = ["Pending", "Under Review", "Repair Scheduled", "Resolved"];

function getStepState(stepIndex, currentStatus) {
  if (currentStatus === "Rejected") return stepIndex === 0 ? "completed" : "pending";
  if (currentStatus === "Resolved") return "completed";
  const ci = STATUS_STEPS.indexOf(currentStatus);
  if (stepIndex < ci)  return "completed";
  if (stepIndex === ci) return "active";
  return "pending";
}

export default function ReportPage() {
  const [reportId,     setReportId]     = useState("");
  const [report,       setReport]       = useState(null);
  const [loading,      setLoading]      = useState(false);
  const [error,        setError]        = useState("");
  const [emailSent,    setEmailSent]    = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);

  const handleSearch = async () => {
    if (!reportId.trim()) { setError("Please enter a Report ID."); return; }
    setLoading(true); setError(""); setReport(null); setEmailSent(false);
    try {
      const res = await axios.get(`${API_BASE}/report/${reportId.trim().toUpperCase()}`);
      setReport(res.data);
    } catch {
      setError("Report not found. Please check the Report ID and try again.");
    } finally { setLoading(false); }
  };

  const handleSendEmail = async () => {
    setEmailLoading(true);
    try {
      await axios.post(`${API_BASE}/send-email/${report.report_id}`);
      setEmailSent(true);
    } catch {
      alert("Failed to send email. Please check email configuration.");
    } finally { setEmailLoading(false); }
  };

  const pCfg = report ? (PRIORITY_CONFIG[report.priority_level] || PRIORITY_CONFIG["LOW"]) : null;

  return (
    <main id="main-content" className="page-wrapper">

      {/* ── Page Header ── */}
      <div className="page-header">
        <div className="breadcrumb">🏠 Home › Track Report</div>
        <h1 className="page-title">Track Your Report</h1>
        <p className="page-subtitle">
          Enter your Report ID to view the complete damage assessment and current status
        </p>
      </div>

      {/* ── Search Box ── */}
      <div className="report-search-box">
        <div className="search-card">
          <div className="search-icon-big">🔍</div>
          <h2 className="search-title">Enter Report ID</h2>
          <p className="search-sub">Format: RD-YYYY-XXXXXXXX</p>
          <div className="search-input-row">
            <input
              type="text"
              className="search-input"
              placeholder="e.g. RD-2026-AB12CD34"
              value={reportId}
              onChange={e => setReportId(e.target.value.toUpperCase())}
              onKeyDown={e => e.key === "Enter" && handleSearch()}
            />
            <button className="btn-search" onClick={handleSearch} disabled={loading}>
              {loading ? "Searching…" : "Search"}
            </button>
          </div>
          {error && <div className="error-box" style={{ marginTop: "1rem" }}>{error}</div>}
        </div>
      </div>

      {/* ── Report Result ── */}
      {report && pCfg && (
        <div className="report-result-wrapper">

          {/* Status Timeline */}
          <div className="status-timeline-card">
            <div className="stl-title">Report Status</div>
            <div className="status-timeline">
              {STATUS_STEPS.map((step, i) => {
                const state = getStepState(i, report.status);
                return (
                  <div className={`stl-step stl-step-${state}`} key={step}>
                    <div className="stl-dot">
                      {state === "completed" ? "✓" : i + 1}
                    </div>
                    <div className="stl-label">{step}</div>
                    {i < STATUS_STEPS.length - 1 && <div className="stl-line"></div>}
                  </div>
                );
              })}
            </div>
            <div className="stl-status-badge">
              Status: <strong>{report.status}</strong>
              {report.status === "Rejected" && (
                <span style={{ color: "#c0392b", marginLeft: "0.5rem" }}>— See admin notes below</span>
              )}
            </div>
          </div>

          {/* Full Report Card */}
          <div className="full-report-card">
            <div className="frc-header" style={{ background: pCfg.color }}>
              <div className="frc-header-left">
                <div className="frc-report-id">{report.report_id}</div>
                <div className="frc-date">
                  Submitted: {report.generated_at
                    ? new Date(report.generated_at).toLocaleString("en-IN")
                    : "—"}
                </div>
              </div>
              <div className="frc-priority-badge">
                {pCfg.icon} {report.priority_level} PRIORITY
              </div>
            </div>

            <div className="frc-body">

              {/* Citizen Info */}
              <div className="frc-section">
                <div className="frc-section-title">👤 Citizen Information</div>
                <div className="frc-info-grid">
                  <div className="frc-info-item">
                    <span className="frc-info-label">Name</span>
                    <span className="frc-info-value">{report.citizen_name || "—"}</span>
                  </div>
                  <div className="frc-info-item">
                    <span className="frc-info-label">Email</span>
                    <span className="frc-info-value">{report.citizen_email || "Not provided"}</span>
                  </div>
                  <div className="frc-info-item frc-full">
                    <span className="frc-info-label">Location</span>
                    <span className="frc-info-value">
                      {report.location?.address || (typeof report.location === "string" ? report.location : "") || "—"}
                      {report.location?.latitude && (
                        <div style={{ marginTop: "0.4rem", fontSize: "0.8rem", color: "#666", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          📍 GPS: {Number(report.location.latitude).toFixed(6)}, {Number(report.location.longitude).toFixed(6)}
                          <a
                            href={`https://www.openstreetmap.org/?mlat=${report.location.latitude}&mlon=${report.location.longitude}#map=17/${report.location.latitude}/${report.location.longitude}`}
                            target="_blank" rel="noreferrer"
                            style={{ color: "var(--gov-blue,#003366)", textDecoration: "underline" }}
                          >View on Map ↗</a>
                        </div>
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* AI Summary */}
              <div className="frc-section">
                <div className="frc-section-title">🤖 AI Detection Summary</div>
                <div className="frc-info-grid">
                  <div className="frc-info-item">
                    <span className="frc-info-label">Potholes</span>
                    <span className="frc-info-value big">{report.detected_potholes}</span>
                  </div>
                  <div className="frc-info-item">
                    <span className="frc-info-label">Severity</span>
                    <span className="frc-info-value big">{report.highest_severity}</span>
                  </div>
                  <div className="frc-info-item">
                    <span className="frc-info-label">Priority</span>
                    <span className="frc-info-value" style={{ color: pCfg.color, fontWeight: 700 }}>
                      {report.priority_level}
                    </span>
                  </div>
                  <div className="frc-info-item">
                    <span className="frc-info-label">Confidence</span>
                    <span className="frc-info-value">
                      {(parseFloat(report.confidence_level) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="frc-info-item frc-full">
                    <span className="frc-info-label">Recommended Action</span>
                    <span className="frc-info-value" style={{ color: pCfg.color }}>
                      {report.recommended_action}
                    </span>
                  </div>
                </div>
              </div>

              {/* Images */}
              <div className="frc-section">
                <div className="frc-section-title">📸 Detection Images</div>
                <div className="frc-images">
                  <div className="frc-image-box">
                    <div className="frc-image-label">Original</div>
                    <img src={`${API_BASE}${report.original_image_url}`} alt="Original" />
                  </div>
                  <div className="frc-image-box">
                    <div className="frc-image-label">AI Processed</div>
                    <img src={`${API_BASE}${report.processed_image_url}`} alt="Processed" />
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="frc-actions">
                <button className="btn-print" onClick={() => window.print()}>
                  🖨️ Print Report
                </button>
                {report.citizen_email && (
                  <button
                    className="btn-email"
                    onClick={handleSendEmail}
                    disabled={emailLoading || emailSent}
                  >
                    {emailSent ? "✅ Email Sent!" : emailLoading ? "Sending…" : "📧 Resend Email"}
                  </button>
                )}
              </div>

            </div>
          </div>
        </div>
      )}
    </main>
  );
}