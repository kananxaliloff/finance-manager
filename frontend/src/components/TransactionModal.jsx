import { useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Target,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Info,
} from 'lucide-react';
import Modal from './Modal';
import CategoryPicker from './CategoryPicker';
import { apiRequest } from '../api/client';
import { formatMoney, getCurrencySymbol } from '../utils/format';

const MODES = [
  { value: 'EXPENSE', label: 'Expense', Icon: ArrowUpRight },
  { value: 'INCOME', label: 'Income', Icon: ArrowDownLeft },
  { value: 'TRANSFER', label: 'Transfer', Icon: ArrowLeftRight },
  { value: 'ASSIGN', label: 'Assign', Icon: Target },
];

export default function TransactionModal({
  isOpen,
  onClose,
  accounts = [],
  targets = [],
  categories = [],
  defaultCurrency = 'AZN',
  initialPreset = null,
  onRequestCreateCategory,
  onSaved,
  onUnauthorized,
}) {
  const formId = useId();
  const [mode, setMode] = useState('EXPENSE');
  const [amount, setAmount] = useState('');
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [categoryId, setCategoryId] = useState(null);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const safeAccounts = useMemo(() => (Array.isArray(accounts) ? accounts : []), [accounts]);
  const safeTargets = useMemo(() => (Array.isArray(targets) ? targets : []), [targets]);

  useEffect(() => {
    if (!isOpen) return;

    const presetMode = initialPreset?.mode || 'EXPENSE';
    const validMode = MODES.some((m) => m.value === presetMode) ? presetMode : 'EXPENSE';
    setMode(validMode);
    setAmount('');
    setDescription('');
    setCategoryId(initialPreset?.categoryId ?? null);
    setError('');
    setSubmitting(false);

    const firstAccountId = safeAccounts[0]?.ID ? String(safeAccounts[0].ID) : '';
    const secondAccountId = safeAccounts[1]?.ID ? String(safeAccounts[1].ID) : '';
    const firstTargetId = safeTargets[0]?.ID ? String(safeTargets[0].ID) : '';

    const presetAccount = initialPreset?.accountId ? String(initialPreset.accountId) : firstAccountId;
    const presetTarget = initialPreset?.targetId ? String(initialPreset.targetId) : firstTargetId;

    setSourceAccountId(presetAccount);
    setDestinationAccountId(
      secondAccountId && secondAccountId !== presetAccount
        ? secondAccountId
        : firstAccountId !== presetAccount
          ? firstAccountId
          : ''
    );
    setTargetId(presetTarget);
  }, [isOpen, initialPreset, safeAccounts, safeTargets]);

  const selectedSourceAccount = useMemo(
    () => safeAccounts.find((a) => String(a.ID) === String(sourceAccountId)) || null,
    [safeAccounts, sourceAccountId]
  );

  const selectedDestAccount = useMemo(
    () => safeAccounts.find((a) => String(a.ID) === String(destinationAccountId)) || null,
    [safeAccounts, destinationAccountId]
  );

  const selectedTarget = useMemo(
    () => safeTargets.find((t) => String(t.ID) === String(targetId)) || null,
    [safeTargets, targetId]
  );

  const isCrossCurrencyTransfer =
    mode === 'TRANSFER' &&
    Boolean(selectedSourceAccount) &&
    Boolean(selectedDestAccount) &&
    selectedSourceAccount.Currency !== selectedDestAccount.Currency;

  const effectiveCurrency = useMemo(() => {
    if (mode === 'ASSIGN') {
      return selectedTarget?.Currency || defaultCurrency || 'AZN';
    }
    return selectedSourceAccount?.Currency || defaultCurrency || 'AZN';
  }, [mode, selectedTarget, selectedSourceAccount, defaultCurrency]);

  const missingDependencyMessage = useMemo(() => {
    if ((mode === 'EXPENSE' || mode === 'INCOME') && safeAccounts.length < 1) {
      return 'Add at least one account first before recording income or expenses.';
    }
    if (mode === 'TRANSFER' && safeAccounts.length < 2) {
      return 'You need at least two accounts to record an account-to-account transfer.';
    }
    if (mode === 'ASSIGN' && safeTargets.length < 1) {
      return 'Create a savings, wishlist, or debt target first to assign money.';
    }
    return '';
  }, [mode, safeAccounts.length, safeTargets.length]);

  const handleModeChange = (nextMode) => {
    if (nextMode !== mode) {
      setCategoryId(null);
    }
    setMode(nextMode);
    setError('');
    if (nextMode === 'TRANSFER' && sourceAccountId && destinationAccountId === sourceAccountId) {
      const other = safeAccounts.find((a) => String(a.ID) !== String(sourceAccountId));
      setDestinationAccountId(other ? String(other.ID) : '');
    }
  };

  const handleSourceChange = (nextSourceId) => {
    setSourceAccountId(nextSourceId);
    if (mode === 'TRANSFER' && nextSourceId === destinationAccountId) {
      const other = safeAccounts.find((a) => String(a.ID) !== String(nextSourceId));
      setDestinationAccountId(other ? String(other.ID) : '');
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (missingDependencyMessage) {
      setError(missingDependencyMessage);
      return;
    }

    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      return;
    }

    let payload = null;

    if (mode === 'EXPENSE' || mode === 'INCOME') {
      if (!selectedSourceAccount) {
        setError('Please select an account.');
        return;
      }
      payload = {
        amount: parsedAmount,
        currency: selectedSourceAccount.Currency || defaultCurrency || 'AZN',
        type: mode,
        description: description.trim(),
        sourceAccountId: selectedSourceAccount.ID,
        destinationAccountId: null,
        targetId: null,
        categoryId: categoryId != null ? Number(categoryId) : null,
      };
    } else if (mode === 'TRANSFER') {
      if (!selectedSourceAccount) {
        setError('Please select a source account.');
        return;
      }
      const destAccount = safeAccounts.find(
        (a) => String(a.ID) === String(destinationAccountId)
      );
      if (!destAccount) {
        setError('Please select a destination account.');
        return;
      }
      if (destAccount.ID === selectedSourceAccount.ID) {
        setError('Source and destination accounts must be different.');
        return;
      }
      if (selectedSourceAccount.Currency !== destAccount.Currency) {
        setError(
          "Cross-currency transfers aren't supported yet. Choose two accounts in the same currency."
        );
        return;
      }
      payload = {
        amount: parsedAmount,
        currency: selectedSourceAccount.Currency || defaultCurrency || 'AZN',
        type: 'TRANSFER',
        description: description.trim(),
        sourceAccountId: selectedSourceAccount.ID,
        destinationAccountId: destAccount.ID,
        targetId: null,
        categoryId: null,
      };
    } else if (mode === 'ASSIGN') {
      if (!selectedTarget) {
        setError('Please select a target.');
        return;
      }
      // Virtual target allocation: keep sourceAccountId & destinationAccountId null
      // so Actual Money is never double-subtracted in GetDashboard.
      payload = {
        amount: parsedAmount,
        currency: selectedTarget.Currency || defaultCurrency || 'AZN',
        type: 'TRANSFER',
        description: description.trim() || `Assign to ${selectedTarget.Name}`,
        sourceAccountId: null,
        destinationAccountId: null,
        targetId: selectedTarget.ID,
        categoryId: null,
      };
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/v1/finance/transactions', {
        method: 'POST',
        body: payload,
      });

      const toastLabels = {
        EXPENSE: 'Expense recorded.',
        INCOME: 'Income recorded.',
        TRANSFER: 'Transfer recorded.',
        ASSIGN: 'Assigned to target.',
      };
      onSaved?.(toastLabels[mode] || 'Transaction recorded.');
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to record transaction.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitLabel = {
    EXPENSE: 'Record Expense',
    INCOME: 'Record Income',
    TRANSFER: 'Record Transfer',
    ASSIGN: 'Assign to Target',
  }[mode];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="New Transaction"
      subtitle="Every entry writes directly to your ledger for accurate balances."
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
            disabled={submitting || Boolean(missingDependencyMessage) || isCrossCurrencyTransfer}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Recording…
              </>
            ) : (
              submitLabel
            )}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="auth-form" noValidate>
        <div className="form-field">
          <span className="field-label">Transaction Mode</span>
          <div
            className="segmented-control segmented-control-4"
            role="tablist"
            aria-label="Transaction mode"
          >
            {MODES.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                className={`segmented-btn ${mode === value ? 'active' : ''}`}
                onClick={() => handleModeChange(value)}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
        </div>

        {missingDependencyMessage && (
          <div className="modal-callout modal-callout-warning" role="status">
            <AlertTriangle size={16} />
            <span>{missingDependencyMessage}</span>
          </div>
        )}

        {isCrossCurrencyTransfer && (
          <div className="modal-callout modal-callout-warning" role="alert">
            <AlertTriangle size={16} />
            <span>
              Cross-currency transfers aren&apos;t supported yet. Choose two accounts in the same currency.
            </span>
          </div>
        )}

        {error && (
          <div className="modal-callout modal-callout-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="form-field">
          <label htmlFor={`${formId}-amount`} className="field-label">
            Amount ({effectiveCurrency} {getCurrencySymbol(effectiveCurrency)})
          </label>
          <input
            id={`${formId}-amount`}
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            className="input tabular-nums"
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            autoFocus
            required
          />
        </div>

        {(mode === 'EXPENSE' || mode === 'INCOME' || mode === 'TRANSFER') && safeAccounts.length > 0 && (
          <div className={mode === 'TRANSFER' ? 'form-row' : 'form-field'}>
            <div className="form-field">
              <label htmlFor={`${formId}-source`} className="field-label">
                {mode === 'INCOME' ? 'Deposit to Account' : 'From Account'}
              </label>
              <select
                id={`${formId}-source`}
                className="select"
                value={sourceAccountId}
                onChange={(event) => handleSourceChange(event.target.value)}
                required
              >
                <option value="">Select account…</option>
                {safeAccounts.map((acc) => (
                  <option key={acc.ID} value={acc.ID}>
                    {acc.Name} ({formatMoney(acc.Balance, acc.Currency)})
                  </option>
                ))}
              </select>
            </div>

            {mode === 'TRANSFER' && (
              <div className="form-field">
                <label htmlFor={`${formId}-dest`} className="field-label">
                  To Account
                </label>
                <select
                  id={`${formId}-dest`}
                  className="select"
                  value={destinationAccountId}
                  onChange={(event) => setDestinationAccountId(event.target.value)}
                  required
                >
                  <option value="">Select destination…</option>
                  {safeAccounts
                    .filter((acc) => String(acc.ID) !== String(sourceAccountId))
                    .map((acc) => (
                      <option key={acc.ID} value={acc.ID}>
                        {acc.Name} ({formatMoney(acc.Balance, acc.Currency)})
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>
        )}

        {mode === 'ASSIGN' && safeTargets.length > 0 && (
          <>
            <div className="form-field">
              <label htmlFor={`${formId}-target`} className="field-label">
                Assign to Target
              </label>
              <select
                id={`${formId}-target`}
                className="select"
                value={targetId}
                onChange={(event) => setTargetId(event.target.value)}
                required
              >
                <option value="">Select target…</option>
                {safeTargets.map((target) => (
                  <option key={target.ID} value={target.ID}>
                    {target.Name} ({formatMoney(target.AssignedAmount, target.Currency)})
                  </option>
                ))}
              </select>
            </div>

            <div className="modal-callout modal-callout-info">
              <Info size={16} />
              <span>
                Virtual allocation reserves money inside your target and lowers Available Money
                without deducting from your physical account balance.
              </span>
            </div>
          </>
        )}

        {(mode === 'EXPENSE' || mode === 'INCOME') && (
          <div className="form-field">
            <span className="field-label">Category (optional)</span>
            <CategoryPicker
              categories={categories}
              type={mode}
              value={categoryId}
              onChange={setCategoryId}
              disabled={submitting}
              isOpen={isOpen}
              onAddCategory={
                onRequestCreateCategory
                  ? (prefill) =>
                      onRequestCreateCategory({
                        type: mode,
                        parent: null,
                        initialName: prefill || '',
                        onCreated: (cat) => {
                          if (cat?.ID != null) setCategoryId(cat.ID);
                        },
                      })
                  : undefined
              }
              onAddSubcategory={
                onRequestCreateCategory
                  ? (parentCat) =>
                      onRequestCreateCategory({
                        type: mode,
                        parent: parentCat,
                        initialName: '',
                        onCreated: (cat) => {
                          if (cat?.ID != null) setCategoryId(cat.ID);
                        },
                      })
                  : undefined
              }
            />
          </div>
        )}

        <div className="form-field">
          <label htmlFor={`${formId}-desc`} className="field-label">
            Description
          </label>
          <input
            id={`${formId}-desc`}
            type="text"
            className="input"
            placeholder={
              mode === 'INCOME'
                ? 'e.g. Monthly Salary'
                : mode === 'EXPENSE'
                  ? 'e.g. Groceries, Rent'
                  : mode === 'TRANSFER'
                    ? 'e.g. Move cash to card'
                    : 'e.g. Monthly emergency contribution'
            }
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
}
