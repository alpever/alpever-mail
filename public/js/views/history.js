/**
 * History & Detailed Audit Logs Controller
 */

let selectedCampaignForLogs = null;
let currentLogsPage = 1;
let currentLogsStatusFilter = '';

async function loadHistoryView() {
  await populateCampaignsDropdownForLogs();
  await loadCampaignLogsTable();
}

async function populateCampaignsDropdownForLogs() {
  const select = document.getElementById('history-campaign-select');
  if (!select) return;

  try {
    const [campaignsRes, automationsRes] = await Promise.all([
      api.get('/campaigns').catch(() => []),
      api.get('/automations').catch(() => [])
    ]);

    const campaigns = Array.isArray(campaignsRes) ? campaignsRes : (campaignsRes.campaigns || []);
    const automations = Array.isArray(automationsRes) ? automationsRes : (automationsRes.automations || []);

    if (!campaigns.length && !automations.length) {
      select.innerHTML = '<option value="">No campaigns or automations available</option>';
      return;
    }

    let html = '';
    if (campaigns.length) {
      html += '<optgroup label="Mass Campaigns">';
      html += campaigns.map(c => {
        const val = `camp_${c.id}`;
        const isSel = selectedCampaignForLogs === val || selectedCampaignForLogs === String(c.id) || selectedCampaignForLogs === c.id;
        return `
          <option value="${val}" ${isSel ? 'selected' : ''}>
            ${escapeHtml(c.name)} (${c.sent_count || 0} sent • ${c.opened_count || 0} opened) - ${new Date(c.created_at).toLocaleDateString()}
          </option>
        `;
      }).join('');
      html += '</optgroup>';
    }

    if (automations.length) {
      html += '<optgroup label="Scheduled Automations">';
      html += automations.map(a => {
        const val = `auto_${a.id}`;
        const isSel = selectedCampaignForLogs === val;
        return `
          <option value="${val}" ${isSel ? 'selected' : ''}>
            ⚡ [Automation] ${escapeHtml(a.name)} (${a.sent_count || 0} sent • ${a.opened_count || 0} opened) - Daily at ${escapeHtml(a.send_time)}
          </option>
        `;
      }).join('');
      html += '</optgroup>';
    }

    select.innerHTML = html;

    if (!selectedCampaignForLogs) {
      if (campaigns.length) {
        selectedCampaignForLogs = `camp_${campaigns[0].id}`;
      } else if (automations.length) {
        selectedCampaignForLogs = `auto_${automations[0].id}`;
      }
    } else if (typeof selectedCampaignForLogs === 'number' || (!String(selectedCampaignForLogs).startsWith('camp_') && !String(selectedCampaignForLogs).startsWith('auto_'))) {
      selectedCampaignForLogs = `camp_${selectedCampaignForLogs}`;
    }
  } catch (err) {
    console.error('History campaign select load error:', err);
  }
}

async function onHistoryCampaignChange() {
  const select = document.getElementById('history-campaign-select');
  selectedCampaignForLogs = select.value;
  currentLogsPage = 1;
  await loadCampaignLogsTable();
}

function filterLogsByStatus(status) {
  currentLogsStatusFilter = status;
  currentLogsPage = 1;

  // Update filter buttons styling
  document.querySelectorAll('.log-filter-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.status === status);
  });

  loadCampaignLogsTable();
}

async function loadCampaignLogsTable() {
  const tbody = document.getElementById('history-logs-tbody');
  const pagination = document.getElementById('history-logs-pagination');
  const analyticsContainer = document.getElementById('history-analytics-container');
  if (!tbody) return;

  if (!selectedCampaignForLogs) {
    if (analyticsContainer) analyticsContainer.innerHTML = '';
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-dim); padding: 30px;">Select a campaign or automation to view delivery audit logs.</td></tr>`;
    return;
  }

  tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 20px;">Loading logs...</td></tr>`;

  try {
    const isAuto = String(selectedCampaignForLogs).startsWith('auto_');
    const targetId = String(selectedCampaignForLogs).replace(/^(camp_|auto_)/, '');

    let url = isAuto
      ? `/automations/${targetId}/logs?page=${currentLogsPage}&limit=30`
      : `/campaigns/${targetId}/logs?page=${currentLogsPage}&limit=30`;

    if (currentLogsStatusFilter) url += `&status=${currentLogsStatusFilter}`;

    const data = await api.get(url);
    const logs = data.logs || [];

    // Render detailed real-time analytics KPI cards
    if (data.analytics) {
      renderHistoryAnalytics(data.analytics, isAuto);
    }

    if (!logs.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-dim); padding: 30px;">No logs match the current filter.</td></tr>`;
      pagination.innerHTML = '';
      return;
    }

    tbody.innerHTML = logs.map(l => {
      const badgeClass = {
        sent: 'badge-success',
        failed: 'badge-danger',
        pending: 'badge-secondary'
      }[l.status] || 'badge-secondary';

      const isOpened = Boolean(l.opened_at);
      const openHtml = isOpened ? `
        <div>
          <div style="display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 6px; background: rgba(16, 185, 129, 0.12); color: #10b981; font-weight: 600; font-size: 11px;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
            Opened (${l.open_count || 1}x)
          </div>
          <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">
            ${new Date(l.opened_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • ${new Date(l.opened_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
          </div>
        </div>
      ` : `
        <span style="color: var(--text-dim); font-size: 11px; padding: 2px 7px; border-radius: 4px; background: rgba(148, 163, 184, 0.08);">
          Unopened
        </span>
      `;

      return `
        <tr>
          <td>#${l.id}</td>
          <td><strong>${escapeHtml(l.recipient_name || '—')}</strong></td>
          <td><code>${escapeHtml(l.email)}</code></td>
          <td><span class="badge ${badgeClass}">${l.status}</span></td>
          <td>${openHtml}</td>
          <td>
            ${l.resend_id ? `<span style="font-family: var(--font-mono); font-size: 11px; color: #a5b4fc;">${escapeHtml(l.resend_id)}</span>` : '<span style="color: var(--text-dim);">—</span>'}
            ${l.error_message ? `<div style="font-size: 11px; color: var(--color-danger); margin-top: 3px;">${escapeHtml(l.error_message)}</div>` : ''}
          </td>
          <td style="font-size: 12px; color: var(--text-dim);">
            ${l.sent_at ? `${new Date(l.sent_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • ${new Date(l.sent_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : 'Pending'}
          </td>
        </tr>
      `;
    }).join('');

    // Render modern pagination
    if (window.renderPaginationControls && pagination) {
      window.renderPaginationControls({
        containerId: 'history-logs-pagination',
        currentPage: data.page,
        totalPages: data.totalPages,
        totalItems: data.total,
        limit: data.limit,
        onPageChangeName: 'changeLogsPage',
        itemName: 'recipient logs'
      });
    }
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" style="color: var(--color-danger); padding: 20px;">Error: ${escapeHtml(err.message)}</td></tr>`;
  }
}

function renderHistoryAnalytics(analytics, isAuto = false) {
  const container = document.getElementById('history-analytics-container');
  if (!container) return;
  if (!analytics) {
    container.innerHTML = '';
    return;
  }

  const total = Number(analytics.total || 0);
  const sent = Number(analytics.sent || 0);
  const opened = Number(analytics.opened || 0);
  const unopened = Number(analytics.unopened || 0);
  const failed = Number(analytics.failed || 0);
  const pending = Number(analytics.pending !== undefined ? analytics.pending : Math.max(0, total - (sent + failed)));
  const totalOpens = Number(analytics.totalOpens || 0);
  const openRate = analytics.openRate || 0;
  const deliveryRate = analytics.deliveryRate || 0;
  const avgPerReader = opened > 0 ? (totalOpens / opened).toFixed(1) : '0';

  container.innerHTML = `
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px;">
      <!-- Total Audience -->
      <div style="background: #ffffff; border: 1px solid var(--border-subtle); border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-muted);">Total Audience</span>
          <span style="font-size: 16px;">👥</span>
        </div>
        <div style="font-size: 22px; font-weight: 800; color: var(--text-main); line-height: 1.2;">
          ${total.toLocaleString()}
        </div>
        <div style="font-size: 11px; color: var(--text-dim); margin-top: 4px;">
          ${pending.toLocaleString()} in queue
        </div>
      </div>

      <!-- Total Sent / Dispatched -->
      <div style="background: #ffffff; border: 1px solid var(--border-subtle); border-left: 3px solid #3b82f6; border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #2563eb;">Total Sent</span>
          <span style="font-size: 16px;">📤</span>
        </div>
        <div style="font-size: 22px; font-weight: 800; color: #1e3a8a; line-height: 1.2;">
          ${sent.toLocaleString()}
        </div>
        <div style="font-size: 11px; color: #2563eb; font-weight: 600; margin-top: 4px;">
          ${deliveryRate}% dispatched
        </div>
      </div>

      ${isAuto ? `
      <!-- Pending to Send (Only for Scheduled Automations) -->
      <div style="background: #ffffff; border: 1px solid var(--border-subtle); border-left: 3px solid #f97316; border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #ea580c;">Pending to Send</span>
          <span style="font-size: 16px;">⏳</span>
        </div>
        <div style="font-size: 22px; font-weight: 800; color: #9a3412; line-height: 1.2;">
          ${pending.toLocaleString()}
        </div>
        <div style="font-size: 11px; color: #ea580c; font-weight: 600; margin-top: 4px;">
          ${total > 0 ? ((pending / total) * 100).toFixed(1) : 0}% remaining queue
        </div>
      </div>
      ` : ''}

      <!-- Opened / Seen -->
      <div style="background: #ffffff; border: 1px solid var(--border-subtle); border-left: 3px solid #10b981; border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #059669;">Opened / Seen</span>
          <span style="font-size: 16px;">👁️</span>
        </div>
        <div style="font-size: 22px; font-weight: 800; color: #065f46; line-height: 1.2;">
          ${opened.toLocaleString()}
        </div>
        <div style="font-size: 11px; color: #059669; font-weight: 700; margin-top: 4px;">
          ${openRate}% Open Rate
        </div>
      </div>

      <!-- Total Opens / Reads -->
      <div style="background: #ffffff; border: 1px solid var(--border-subtle); border-left: 3px solid #8b5cf6; border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #7c3aed;">Total Reads</span>
          <span style="font-size: 16px;">🔄</span>
        </div>
        <div style="font-size: 22px; font-weight: 800; color: #5b21b6; line-height: 1.2;">
          ${totalOpens.toLocaleString()}
        </div>
        <div style="font-size: 11px; color: #7c3aed; font-weight: 600; margin-top: 4px;">
          ${avgPerReader} avg reads/reader
        </div>
      </div>

      <!-- Unopened -->
      <div style="background: #ffffff; border: 1px solid var(--border-subtle); border-left: 3px solid #94a3b8; border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b;">Unopened</span>
          <span style="font-size: 16px;">📩</span>
        </div>
        <div style="font-size: 22px; font-weight: 800; color: #334155; line-height: 1.2;">
          ${unopened.toLocaleString()}
        </div>
        <div style="font-size: 11px; color: var(--text-dim); margin-top: 4px;">
          Sent but unread
        </div>
      </div>

      <!-- Bounced / Failed -->
      <div style="background: #ffffff; border: 1px solid var(--border-subtle); border-left: 3px solid ${failed > 0 ? '#ef4444' : '#cbd5e1'}; border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: ${failed > 0 ? '#dc2626' : '#64748b'};">Failed / Bounces</span>
          <span style="font-size: 16px;">⚠️</span>
        </div>
        <div style="font-size: 22px; font-weight: 800; color: ${failed > 0 ? '#991b1b' : '#64748b'}; line-height: 1.2;">
          ${failed.toLocaleString()}
        </div>
        <div style="font-size: 11px; color: ${failed > 0 ? '#dc2626' : 'var(--text-dim)'}; margin-top: 4px;">
          ${failed === 0 ? '0 delivery errors' : `${failed} delivery issues`}
        </div>
      </div>
    </div>
  `;
}

function changeLogsPage(page) {
  currentLogsPage = page;
  loadCampaignLogsTable();
}

function exportCampaignLogsCSV() {
  if (!selectedCampaignForLogs) {
    showToast('Please select a campaign or automation first', 'warning');
    return;
  }
  const isAuto = String(selectedCampaignForLogs).startsWith('auto_');
  const targetId = String(selectedCampaignForLogs).replace(/^(camp_|auto_)/, '');
  const exportUrl = isAuto ? `/api/automations/${targetId}/export` : `/api/campaigns/${targetId}/export`;
  window.open(exportUrl, '_blank');
}

function viewCampaignDetails(campaignId) {
  selectedCampaignForLogs = `camp_${campaignId}`;
  navigateTo('history');
}

function viewAutomationDetails(autoId) {
  selectedCampaignForLogs = `auto_${autoId}`;
  navigateTo('history');
}

window.loadHistoryView = loadHistoryView;
window.onHistoryCampaignChange = onHistoryCampaignChange;
window.filterLogsByStatus = filterLogsByStatus;
window.changeLogsPage = changeLogsPage;
window.exportCampaignLogsCSV = exportCampaignLogsCSV;
window.viewCampaignDetails = viewCampaignDetails;
window.viewAutomationDetails = viewAutomationDetails;
