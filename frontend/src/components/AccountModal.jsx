import { useEffect, useId, useState } from 'react';
import { Banknote, CreditCard, AlertCircle, Loader2 } from 'lucide-react';
import Modal from './Modal';
import { apiRequest } from '../api/client';
import { SUPPORTED_CURRENCIES } from '../utils/format';

export default function AccountModal({
  isOpen,
  onClose,
  editingAccount = null,
  defaultCurrency = 'AZN',
  onSaved,
  onUnauthorized,
}) {
  const formId = useId();
  const isEditing = Boolean(editingAccount);

  const [type, setType] = useState('CASH');
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency || 'AZN');
  const [balance, setBalance] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingAccount) {
      setType(editingAccount.Type === 'CARD' ? 'CARD' : 'CASH');
      setName(editingAccount.Name || '');
      setCurrency(editingAccount.Currency || defaultCurrency || 'AZN');
      setBalance('');
      setCardNumber(editingAccount.CardNumber || '');
    } else {
      setType('CASH');
      setName('');
      setCurrency(defaultCurrency || 'AZN');
      setBalance('');
      setCardNumber('');
    }
    setError('');
    setSubmitting(false);
  }, [isOpen, editingAccount, defaultCurrency]);

  const handleCardNumberChange = (event) => {
    const digitsOnly = event.target.value.replace(/\D/g, '').slice(0, 16);
    setCardNumber(digitsOnly);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Please enter an account name.');
      return;
    }

    const cleanCardDigits = cardNumber.replace(/\D/g, '');
    if (type === 'CARD' && cleanCardDigits.length !== 16) {
      setError('Please enter a valid 16-digit card number.');
      return;
    }

    if (!isEditing) {
      const parsedBalance = parseFloat(balance);
      if (!Number.isFinite(parsedBalance) || parsedBalance <= 0) {
        setError('Starting balance must be greater than 0.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isEditing) {
        const payload = {
          name: trimmedName,
          currency,
          type,
          cardNumber: type === 'CARD' ? cleanCardDigits : '',
        };
        await apiRequest(`/api/v1/finance/accounts/${editingAccount.ID}`, {
          method: 'PATCH',
          body: payload,
        });
        onSaved?.('Account updated.');
      } else {
        const payload = {
          name: trimmedName,
          balance: parseFloat(balance),
          currency,
          type,
          cardNumber: type === 'CARD' ? cleanCardDigits : null,
        };
        await apiRequest('/api/v1/finance/accounts', {
          method: 'POST',
          body: payload,
        });
        onSaved?.('Account created.');
      }
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to save account.');
    } finally {
      setSubmitting(false);
    }
  };

  const formattedCardHint =
    cardNumber.length > 0
      ? cardNumber.replace(/(\d{4})(?=\d)/g, '$1 ')
      : 'Digits only — stored masked on your dashboard.';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Account' : 'Add Account'}
      subtitle={
        isEditing
          ? 'Update account details without altering ledger history.'
          : 'Track where your actual money lives across wallets and cards.'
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
              'Create Account'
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
          <span className="field-label">Account Type</span>
          <div className="segmented-control" role="tablist" aria-label="Account type">
            <button
              type="button"
              role="tab"
              aria-selected={type === 'CASH'}
              className={`segmented-btn ${type === 'CASH' ? 'active' : ''}`}
              onClick={() => setType('CASH')}
            >
              <Banknote size={14} />
              Cash Wallet
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={type === 'CARD'}
              className={`segmented-btn ${type === 'CARD' ? 'active' : ''}`}
              onClick={() => setType('CARD')}
            >
              <CreditCard size={14} />
              Bank Card
            </button>
          </div>
        </div>

        <div className="form-row">
          <div className="form-field">
            <label htmlFor={`${formId}-name`} className="field-label">
              Account Name
            </label>
            <input
              id={`${formId}-name`}
              type="text"
              className="input"
              placeholder={type === 'CARD' ? 'e.g. Kapital Bank' : 'e.g. Cash Wallet'}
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
            <label htmlFor={`${formId}-balance`} className="field-label">
              Starting Balance ({currency})
            </label>
            <input
              id={`${formId}-balance`}
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              className="input tabular-nums"
              placeholder="0.00"
              value={balance}
              onChange={(event) => setBalance(event.target.value)}
              required
            />
            <span className="field-hint">
              Recorded as an Initial Balance income entry in your ledger.
            </span>
          </div>
        )}

        {type === 'CARD' && (
          <div className="form-field">
            <label htmlFor={`${formId}-card`} className="field-label">
              16-Digit Card Number
            </label>
            <input
              id={`${formId}-card`}
              type="text"
              inputMode="numeric"
              className="input tabular-nums"
              placeholder="1234567812345678"
              value={cardNumber}
              onChange={handleCardNumberChange}
              maxLength={16}
              required
            />
            <span className="field-hint tabular-nums">{formattedCardHint}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}
