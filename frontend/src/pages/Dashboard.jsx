import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from 'lucide-react';
import Navbar from '../components/Navbar';
import StatusBadge from '../components/StatusBadge';
import ServiceModal from '../components/ServiceModal';
import api, { extractApiError } from '../services/api';

const EMPTY_SUMMARY = {
  totalServices: 0,
  upCount: 0,
  degradedCount: 0,
  downCount: 0,
  avgLatencyMs: 0,
  openIncidentsCount: 0,
};

export default function Dashboard() {
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [checkingIds, setCheckingIds] = useState(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchSummary = useCallback(async () => {
    const { data } = await api.get('/services/summary');
    setSummary({
      totalServices: data.totalServices ?? 0,
      upCount: data.upCount ?? 0,
      degradedCount: data.degradedCount ?? 0,
      downCount: data.downCount ?? 0,
      avgLatencyMs: data.avgLatencyMs ?? 0,
      openIncidentsCount: data.openIncidentsCount ?? 0,
    });
  }, []);

  const fetchServices = useCallback(async () => {
    const params = {};
    if (statusFilter) params.status = statusFilter;
    if (tagFilter) params.tag = tagFilter;
    if (debouncedSearch) params.search = debouncedSearch;

    const { data } = await api.get('/services', { params });
    setServices(Array.isArray(data.services) ? data.services : []);
  }, [statusFilter, tagFilter, debouncedSearch]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      await Promise.all([fetchSummary(), fetchServices()]);
    } catch (err) {
      setError(extractApiError(err, 'Failed to load services dashboard.'));
    } finally {
      setLoading(false);
    }
  }, [fetchSummary, fetchServices]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleOpenAddModal = () => {
    setEditingService(null);
    setModalOpen(true);
  };

  const handleOpenEditModal = (service) => {
    setEditingService(service);
    setModalOpen(true);
  };

  const handleSaveService = async (payload) => {
    if (editingService) {
      await api.put(`/services/${editingService.id}`, payload);
    } else {
      await api.post('/services', payload);
    }
    await Promise.all([fetchSummary(), fetchServices()]);
  };

  const handleCheckNow = async (serviceId) => {
    setCheckingIds((prev) => {
      const next = new Set(prev);
      next.add(serviceId);
      return next;
    });
    setError('');

    try {
      const { data } = await api.post(`/services/${serviceId}/check`);
      if (data?.service) {
        setServices((prev) =>
          prev.map((item) => (item.id === serviceId ? data.service : item))
        );
      }
      await fetchSummary();
    } catch (err) {
      setError(extractApiError(err, 'Failed to run health check.'));
    } finally {
      setCheckingIds((prev) => {
        const next = new Set(prev);
        next.delete(serviceId);
        return next;
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');

    try {
      await api.delete(`/services/${deleteTarget.id}`);
      setDeleteTarget(null);
      await Promise.all([fetchSummary(), fetchServices()]);
    } catch (err) {
      setError(extractApiError(err, 'Failed to delete service.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('');
    setTagFilter('');
  };

  const hasActiveFilters = Boolean(debouncedSearch || statusFilter || tagFilter);
  const unhealthyCount = summary.downCount + summary.degradedCount;

  return (
    <div className="app-shell">
      <Navbar />

      <main className="main-container">
        <div className="page-header">
          <div>
            <h1 className="page-title">Service Monitors</h1>
            <p className="page-subtitle">
              Track endpoint uptime, response latency, and health checks across environments.
            </p>
          </div>

          <button type="button" className="btn btn-primary" onClick={handleOpenAddModal}>
            <Plus size={16} aria-hidden="true" />
            <span>Add Service</span>
          </button>
        </div>

        {error && (
          <div className="alert-error" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <section className="kpi-grid" aria-label="Service health summary">
          <div className="kpi-card">
            <span className="kpi-label">Total Services</span>
            <span className="kpi-value">{summary.totalServices}</span>
            <span className="kpi-meta">
              {summary.openIncidentsCount} open{' '}
              {summary.openIncidentsCount === 1 ? 'incident' : 'incidents'}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">Healthy (UP)</span>
            <span className="kpi-value healthy">{summary.upCount}</span>
            <span className="kpi-meta">
              {summary.totalServices > 0
                ? `${Math.round((summary.upCount / summary.totalServices) * 100)}% operational`
                : 'No services checked'}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">Down / Degraded</span>
            <span className={`kpi-value ${unhealthyCount > 0 ? 'attention' : ''}`}>
              {unhealthyCount}
            </span>
            <span className="kpi-meta">
              {summary.downCount} down · {summary.degradedCount} degraded
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">Avg Latency</span>
            <span className="kpi-value mono">{summary.avgLatencyMs} ms</span>
            <span className="kpi-meta">Across checked endpoints</span>
          </div>
        </section>

        <section className="surface-card" aria-label="Monitored services list">
          <div className="toolbar">
            <div className="toolbar-controls">
              <div className="search-field">
                <Search size={15} className="search-icon" aria-hidden="true" />
                <input
                  type="search"
                  className="input input-with-icon"
                  placeholder="Search by service name or URL…"
                  aria-label="Search monitored services"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                />
              </div>

              <select
                className="select select-filter"
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="UP">UP</option>
                <option value="DEGRADED">DEGRADED</option>
                <option value="DOWN">DOWN</option>
                <option value="PENDING">PENDING</option>
              </select>

              <select
                className="select select-filter"
                aria-label="Filter by environment tag"
                value={tagFilter}
                onChange={(event) => setTagFilter(event.target.value)}
              >
                <option value="">All Tags</option>
                <option value="prod">prod</option>
                <option value="staging">staging</option>
                <option value="dev">dev</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleResetFilters}
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div aria-busy="true" aria-label="Loading monitored services">
              {[1, 2, 3].map((row) => (
                <div key={row} className="skeleton-row">
                  <div className="skeleton-bar" style={{ width: '22%' }} />
                  <div className="skeleton-bar" style={{ width: '32%' }} />
                  <div className="skeleton-bar" style={{ width: '10%' }} />
                  <div className="skeleton-bar" style={{ width: '12%' }} />
                  <div className="skeleton-bar" style={{ width: '14%' }} />
                </div>
              ))}
            </div>
          ) : services.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <Server size={22} aria-hidden="true" />
              </div>
              <h2 className="empty-state-title">
                {hasActiveFilters ? 'No matching services found' : 'No monitored services yet'}
              </h2>
              <p className="empty-state-desc">
                {hasActiveFilters
                  ? 'Try adjusting your search query, status filter, or environment tag.'
                  : 'Add your first micro-service or API endpoint to start tracking uptime and latency.'}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleResetFilters}
                >
                  Reset Filters
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleOpenAddModal}
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>Add First Service</span>
                </button>
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Endpoint URL</th>
                    <th>Tag</th>
                    <th>Status</th>
                    <th className="col-numeric">Last Latency</th>
                    <th className="col-numeric">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {services.map((service) => {
                    const isChecking = checkingIds.has(service.id);
                    return (
                      <tr key={service.id}>
                        <td>
                          <Link to={`/services/${service.id}`} className="service-link">
                            {service.name}
                          </Link>
                          <div className="service-submeta mono">
                            <span>{service.method || 'GET'}</span>
                            <span aria-hidden="true">·</span>
                            <span>HTTP {service.expectedStatus ?? 200}</span>
                          </div>
                        </td>
                        <td>
                          <div className="url-cell mono" title={service.url}>
                            {service.url}
                          </div>
                        </td>
                        <td>
                          <span className="mono" style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                            {service.tag}
                          </span>
                        </td>
                        <td>
                          <StatusBadge status={service.status} />
                        </td>
                        <td className="col-numeric mono">
                          {typeof service.lastLatencyMs === 'number'
                            ? `${service.lastLatencyMs} ms`
                            : '—'}
                        </td>
                        <td className="col-numeric">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleCheckNow(service.id)}
                              disabled={isChecking}
                              aria-label={`Check ${service.name} now`}
                            >
                              {isChecking ? (
                                <RefreshCw size={13} className="spin" aria-hidden="true" />
                              ) : (
                                <Play size={13} aria-hidden="true" />
                              )}
                              <span>{isChecking ? 'Checking…' : 'Check Now'}</span>
                            </button>

                            <button
                              type="button"
                              className="btn btn-secondary btn-icon"
                              onClick={() => handleOpenEditModal(service)}
                              aria-label={`Edit ${service.name}`}
                              title="Edit service"
                            >
                              <Pencil size={14} aria-hidden="true" />
                            </button>

                            <button
                              type="button"
                              className="btn btn-danger-outline btn-icon"
                              onClick={() => setDeleteTarget(service)}
                              aria-label={`Delete ${service.name}`}
                              title="Delete service"
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <ServiceModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSaveService}
        initialService={editingService}
      />

      {deleteTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget && !deleting) {
              setDeleteTarget(null);
            }
          }}
        >
          <div className="modal-panel">
            <div className="modal-header">
              <h2 id="delete-modal-title" className="modal-title">
                Delete Monitored Service
              </h2>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '14px' }}>
                Are you sure you want to delete <strong>{deleteTarget.name}</strong>? All check
                logs and incidents associated with this service will be permanently removed.
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmDelete}
                disabled={deleting}
              >
                {deleting ? 'Deleting…' : 'Delete Service'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
