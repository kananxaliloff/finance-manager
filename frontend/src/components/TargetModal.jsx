import { useEffect, useId, useState } from 'react';
import { PiggyBank, ShoppingBag, Landmark, AlertCircle, Loader2 } from 'lucide-react';
import Modal from './Modal';
import { apiRequest } from '../api/client';
import { SUPPORTED_CURRENCIES } from '../utils/format';

const TARGET_TYPES = [
  { value: 'SAVING', label: 'Savings', Icon: PiggyBank },
  { value: 'PURCHASE', label: 'Wishlist', Icon: ShoppingBag },
  { value: 'DEBT', label: 'Debt', Icon: Landmark },
];

export default function TargetModal({
  isOpen,
  onClose,
  editingTarget = null,
  defaultCurrency = 'AZN',
  onSaved,
  onUnauthorized,
}) {
  const formId = useId();
  const isEditing = Boolean(editingTarget);

  const [type, setType] = useState('SAVING');
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency || 'AZN');
  const [assignedAmount, setAssignedAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingTarget) {
      const validTypes = TARGET_TYPES.map((item) => item.value);
      setType(validTypes.includes(editingTarget.Type) ? editingTarget.Type : 'SAVING');
      setName(editingTarget.Name || '');
      setCurrency(editingTarget.Currency || defaultCurrency || 'AZN');
      setAssignedAmount('');
      setNote(editingTarget.Note || '');
    } else {
      setType('SAVING');
      setName('');
      setCurrency(defaultCurrency || 'AZN');
      setAssignedAmount('');
      setNote('');
    }
    setError('');
    setSubmitting(false);
  }, [isOpen, editingTarget, defaultCurrency]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Please enter a target name.');
      return;
    }

    if (!isEditing) {
      const parsedAmount = parseFloat(assignedAmount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        setError('Initial assigned amount must be greater than 0.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const trimmedNote = note.trim();
      if (isEditing) {
        await apiRequest(`/api/v1/finance/targets/${editingTarget.ID}`, {
          method: 'PATCH',
          body: {
            name: trimmedName,
            currency,
            type,
            note: trimmedNote,
          },
        });
        onSaved?.('Target updated.');
      } else {
        await apiRequest('/api/v1/finance/targets', {
          method: 'POST',
          body: {
            name: trimmedName,
            assignedAmount: parseFloat(assignedAmount),
            currency,
            type,
            note: trimmedNote || null,
          },
        });
        onSaved?.('Target created.');
      }
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to save target.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Target' : 'Add Target'}
      subtitle={
        isEditing
          ? 'Update target label, category, or note.'
          : 'Reserve part of your actual money for a clear goal.'
      }
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            className="btn btn-primary"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Saving…
              </>
            ) : isEditing ? (
              'Save Changes'
            ) : (
              'Create Target'
            )}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="auth-form" noValidate>
        {error && (
          <div className="modal-callout modal-callout-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="form-field">
          <span className="field-label">Target Category</span>
          <div className="segmented-control" role="tablist" aria-label="Target category">
            {TARGET_TYPES.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={type === value}
                className={`segmented-btn ${type === value ? 'active' : ''}`}
                onClick={() => setType(value)}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="form-row">
          <div className="form-field">
            <label htmlFor={`${formId}-name`} className="field-label">
              Target Name
            </label>
            <input
              id={`${formId}-name`}
              type="text"
              className="input"
              placeholder={
                type === 'PURCHASE'
                  ? 'e.g. New Laptop'
                  : type === 'DEBT'
                    ? 'e.g. Car Loan'
                    : 'e.g. Emergency Fund'
              }
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor={`${formId}-currency`} className="field-label">
              Currency
            </label>
            <select
              id={`${formId}-currency`}
              className="select"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
            >
              {SUPPORTED_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!isEditing && (
          <div className="form-field">
            <label htmlFor={`${formId}-amount`} className="field-label">
              Initial Assigned Amount ({currency})
            </label>
            <input
              id={`${formId}-amount`}
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              className="input tabular-nums"
              placeholder="0.00"
              value={assignedAmount}
              onChange={(event) => setAssignedAmount(event.target.value)}
              required
            />
            <span className="field-hint">
              This reserves money from Available without changing Actual Money.
            </span>
          </div>
        )}

        <div className="form-field">
          <label htmlFor={`${formId}-note`} className="field-label">
            Optional Note
          </label>
          <input
            id={`${formId}-note`}
            type="text"
            className="input"
            placeholder="e.g. 6 months of living expenses"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
}
