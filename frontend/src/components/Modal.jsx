import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

const openModalStack = [];
let savedBodyOverflow = '';

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  size = 'md',
  stacked = false,
  children,
  footer,
}) {
  const titleId = useId();
  const backdropMouseDownRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;

    if (openModalStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalStack.push(titleId);

    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      const topModalId = openModalStack[openModalStack.length - 1];
      if (topModalId !== titleId) return;

      event.stopImmediatePropagation();
      event.stopPropagation();
      if (typeof onCloseRef.current === 'function') {
        event.preventDefault();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const index = openModalStack.lastIndexOf(titleId);
      if (index !== -1) {
        openModalStack.splice(index, 1);
      }
      if (openModalStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow;
      }
    };
  }, [isOpen, titleId]);

  if (!isOpen) return null;

  const handleBackdropMouseDown = (event) => {
    backdropMouseDownRef.current = event.target === event.currentTarget;
  };

  const handleBackdropMouseUp = (event) => {
    if (backdropMouseDownRef.current && event.target === event.currentTarget) {
      onClose?.();
    }
    backdropMouseDownRef.current = false;
  };

  const backdropClassName = stacked
    ? 'modal-backdrop modal-backdrop-stacked'
    : 'modal-backdrop';
  const panelClassName = size === 'lg' ? 'modal-panel modal-panel-lg' : 'modal-panel';

  return (
    <div
      className={backdropClassName}
      role="presentation"
      onMouseDown={handleBackdropMouseDown}
      onMouseUp={handleBackdropMouseUp}
    >
      <div
        className={panelClassName}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
            {subtitle && <p className="modal-subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">{children}</div>

        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
