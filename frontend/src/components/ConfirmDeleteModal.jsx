import { AlertCircle, AlertTriangle, Info, Loader2 } from 'lucide-react';
import Modal from './Modal';

export default function ConfirmDeleteModal({
  isOpen,
  onClose,
  title = 'Confirm Delete',
  message,
  confirmLabel = 'Delete',
  loadingLabel = 'Deleting…',
  variant = 'danger',
  loading = false,
  error = '',
  onConfirm,
}) {
  const isNeutral = variant === 'neutral';
  const calloutClass = isNeutral
    ? 'modal-callout modal-callout-info'
    : 'modal-callout modal-callout-warning';
  const CalloutIcon = isNeutral ? Info : AlertTriangle;
  const confirmBtnClass = isNeutral ? 'btn btn-primary' : 'btn btn-danger';

  return (
    <Modal
      isOpen={isOpen}
      onClose={loading ? undefined : onClose}
      title={title}
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="button"
            className={confirmBtnClass}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                {loadingLabel}
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </>
      }
    >
      <div className="auth-form">
        <div className={calloutClass} role="status">
          <CalloutIcon size={16} />
          <span>{message}</span>
        </div>

        {error && (
          <div className="modal-callout modal-callout-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
