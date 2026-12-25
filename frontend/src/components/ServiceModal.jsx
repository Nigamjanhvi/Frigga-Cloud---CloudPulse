import { useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { extractApiError } from '../services/api';

const INITIAL_FORM = {
  name: '',
  url: '',
  method: 'GET',
  expectedStatus: 200,
  tag: 'prod',
};

const isValidHttpUrl = (value) => {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

export default function ServiceModal({ isOpen, onClose, onSubmit, initialService = null }) {
  const isEditing = Boolean(initialService);
  const [form, setForm] = useState(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (initialService) {
      setForm({
        name: initialService.name || '',
        url: initialService.url || '',
        method: initialService.method || 'GET',
        expectedStatus: initialService.expectedStatus ?? 200,
        tag: initialService.tag || 'prod',
      });
    } else {
      setForm(INITIAL_FORM);
    }
    setFieldErrors({});
    setSubmitError('');
  }, [isOpen, initialService]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, submitting]);

  if (!isOpen) return null;

  const validate = () => {
    const nextErrors = {};
    const trimmedName = form.name.trim();
    const trimmedUrl = form.url.trim();
    const statusNum = Number(form.expectedStatus);

    if (!trimmedName) {
      nextErrors.name = 'Service name is required.';
    } else if (trimmedName.length > 100) {
      nextErrors.name = 'Service name cannot exceed 100 characters.';
    }

    if (!trimmedUrl) {
      nextErrors.url = 'Endpoint URL is required.';
    } else if (!isValidHttpUrl(trimmedUrl)) {
      nextErrors.url = 'Enter a valid http:// or https:// URL.';
    }

    if (!Number.isInteger(statusNum) || statusNum < 100 || statusNum > 599) {
      nextErrors.expectedStatus = 'Expected HTTP status must be between 100 and 599.';
    }

    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (submitError) {
      setSubmitError('');
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    setSubmitError('');
    try {
      await onSubmit({
        name: form.name.trim(),
        url: form.url.trim(),
        method: form.method,
        expectedStatus: Number(form.expectedStatus),
        tag: form.tag,
      });
      onClose();
    } catch (error) {
      setSubmitError(extractApiError(error, 'Unable to save service. Please check your inputs.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="service-modal-title" className="modal-title">
            {isEditing ? 'Edit Monitored Service' : 'Add Monitored Service'}
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="modal-body form-stack">
            {submitError && (
              <div className="alert-error" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="service-name" className="form-label">
                Service Name
              </label>
              <input
                id="service-name"
                name="name"
                type="text"
                className="input"
                placeholder="Payments API"
                value={form.name}
                onChange={handleChange}
                disabled={submitting}
                required
              />
              {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="service-url" className="form-label">
                Endpoint URL
              </label>
              <input
                id="service-url"
                name="url"
                type="url"
                className="input mono"
                placeholder="https://api.example.com/health"
                value={form.url}
                onChange={handleChange}
                disabled={submitting}
                required
              />
              {fieldErrors.url && <span className="field-error">{fieldErrors.url}</span>}
            </div>

            <div className="form-row-2">
              <div className="form-group">
                <label htmlFor="service-method" className="form-label">
                  HTTP Method
                </label>
                <select
                  id="service-method"
                  name="method"
                  className="select"
                  value={form.method}
                  onChange={handleChange}
                  disabled={submitting}
                >
                  <option value="GET">GET</option>
                  <option value="HEAD">HEAD</option>
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="service-expected-status" className="form-label">
                  Expected Status
                </label>
                <input
                  id="service-expected-status"
                  name="expectedStatus"
                  type="number"
                  min={100}
                  max={599}
                  className="input mono"
                  value={form.expectedStatus}
                  onChange={handleChange}
                  disabled={submitting}
                  required
                />
                {fieldErrors.expectedStatus && (
                  <span className="field-error">{fieldErrors.expectedStatus}</span>
                )}
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="service-tag" className="form-label">
                Environment Tag
              </label>
              <select
                id="service-tag"
                name="tag"
                className="select"
                value={form.tag}
                onChange={handleChange}
                disabled={submitting}
              >
                <option value="prod">prod</option>
                <option value="staging">staging</option>
                <option value="dev">dev</option>
              </select>
            </div>
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? isEditing
                  ? 'Saving…'
                  : 'Creating…'
                : isEditing
                  ? 'Save Changes'
                  : 'Create Service'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
