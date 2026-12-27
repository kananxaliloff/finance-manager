import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  AlertCircle,
  Loader2,
  Check,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import Modal from './Modal';
import CategoryBadge from './CategoryBadge';
import { apiRequest } from '../api/client';
import {
  CATEGORY_COLORS,
  getCategoryIcon,
  getCategoryToneClass,
  mergeAvailableIcons,
} from '../utils/categories';

export default function CategoryModal({
  isOpen,
  onClose,
  categories = [],
  availableIcons = [],
  editingCategory = null,
  initialParent = null,
  initialName = '',
  defaultType = 'EXPENSE',
  stacked = false,
  onSaved,
  onUnauthorized,
}) {
  const formId = useId();
  const isEditing = Boolean(editingCategory);
  const isCommon = Boolean(
    editingCategory &&
      (editingCategory.Scope === 'COMMON' ||
        (Boolean(editingCategory.IsSystem) && editingCategory.Scope !== 'PERSONAL'))
  );

  const [type, setType] = useState('EXPENSE');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('tag');
  const [color, setColor] = useState('indigo');
  const [parentId, setParentId] = useState('');
  const [draftSubs, setDraftSubs] = useState([]);
  const [activeIconTarget, setActiveIconTarget] = useState('main');
  const [iconQuery, setIconQuery] = useState('');
  const [iconGroup, setIconGroup] = useState('ALL');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);

  const draftIdCounterRef = useRef(1);
  const isBusy = submitting || resetting;

  const resolvedIcons = useMemo(
    () => mergeAvailableIcons(availableIcons),
    [availableIcons]
  );

  const iconGroups = useMemo(() => {
    const groups = [];
    const seen = new Set();
    for (const item of resolvedIcons) {
      if (item.groupName && !seen.has(item.groupName)) {
        seen.add(item.groupName);
        groups.push(item.groupName);
      }
    }
    return groups;
  }, [resolvedIcons]);

  const hasSubcategories = useMemo(
    () =>
      Boolean(
        isEditing &&
          Array.isArray(editingCategory?.Subcategories) &&
          editingCategory.Subcategories.length > 0
      ),
    [isEditing, editingCategory]
  );

  useEffect(() => {
    if (!isOpen) return;

    setError('');
    setSubmitting(false);
    setResetting(false);
    setDraftSubs([]);
    setActiveIconTarget('main');
    setIconQuery('');
    setIconGroup('ALL');

    if (editingCategory) {
      setType(editingCategory.Type === 'INCOME' ? 'INCOME' : 'EXPENSE');
      setName(editingCategory.Name || '');
      setIcon(editingCategory.Icon || 'tag');
      setColor(editingCategory.Color || 'indigo');
      setParentId(editingCategory.ParentID ? String(editingCategory.ParentID) : '');
    } else if (initialParent) {
      setType(initialParent.Type === 'INCOME' ? 'INCOME' : 'EXPENSE');
      setName(initialName ? String(initialName) : '');
      setIcon(initialParent.Icon || 'tag');
      setColor(initialParent.Color || 'indigo');
      setParentId(String(initialParent.ID));
    } else {
      const nextType = defaultType === 'INCOME' ? 'INCOME' : 'EXPENSE';
      setType(nextType);
      setName(initialName ? String(initialName) : '');
      setIcon(nextType === 'INCOME' ? 'briefcase' : 'tag');
      setColor(nextType === 'INCOME' ? 'emerald' : 'indigo');
      setParentId('');
    }
  }, [isOpen, editingCategory, initialParent, initialName, defaultType]);

  const eligibleParents = useMemo(
    () =>
      (Array.isArray(categories) ? categories : []).filter(
        (cat) =>
          cat &&
          cat.Type === type &&
          !cat.ParentID &&
          (!cat.IsHidden ||
            String(cat.ID) === String(editingCategory?.ParentID) ||
            String(cat.ID) === String(initialParent?.ID)) &&
          (!editingCategory || Number(cat.ID) !== Number(editingCategory.ID))
      ),
    [categories, type, editingCategory, initialParent]
  );

  const selectedParentObj = useMemo(
    () =>
      parentId
        ? eligibleParents.find((cat) => String(cat.ID) === String(parentId)) || null
        : null,
    [eligibleParents, parentId]
  );

  const canBuildInitialSubs = !isEditing && !parentId;

  const activeDraftSubIndex = useMemo(() => {
    if (!canBuildInitialSubs || activeIconTarget === 'main') return -1;
    return draftSubs.findIndex((row) => row.id === activeIconTarget);
  }, [canBuildInitialSubs, activeIconTarget, draftSubs]);

  const activeDraftSub =
    activeDraftSubIndex >= 0 ? draftSubs[activeDraftSubIndex] : null;

  const currentTargetIcon = activeDraftSub ? activeDraftSub.icon : icon;

  const currentIconMeta = useMemo(
    () => resolvedIcons.find((item) => item.slug === currentTargetIcon) || null,
    [resolvedIcons, currentTargetIcon]
  );

  const currentIconLabel = currentIconMeta ? currentIconMeta.label : currentTargetIcon;

  const filteredIcons = useMemo(() => {
    const q = iconQuery.trim().toLowerCase();
    return resolvedIcons.filter((item) => {
      if (iconGroup !== 'ALL' && item.groupName !== iconGroup) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.groupName.toLowerCase().includes(q)
      );
    });
  }, [resolvedIcons, iconGroup, iconQuery]);

  const toneClass = getCategoryToneClass(color);
  const PreviewIcon = getCategoryIcon(icon);
  const previewName = name.trim() || 'Category name';
  const typeLocked = isEditing || Boolean(selectedParentObj);
  const parentLocked = hasSubcategories || isCommon;

  const handleTypeChange = (nextType) => {
    if (typeLocked) return;
    setType(nextType);
    setParentId('');
  };

  const handleParentChange = (nextParentId) => {
    if (parentLocked) return;
    setParentId(nextParentId);
    if (nextParentId) {
      setActiveIconTarget('main');
    }
    if (nextParentId && !isEditing) {
      const parent = eligibleParents.find((cat) => String(cat.ID) === String(nextParentId));
      if (parent?.Type) {
        setType(parent.Type);
      }
      if (parent?.Color) {
        setColor(parent.Color);
      }
    }
  };

  const handleAddDraftSub = () => {
    const nextId = `draft-${draftIdCounterRef.current}`;
    draftIdCounterRef.current += 1;
    setDraftSubs((prev) => [...prev, { id: nextId, name: '', icon: icon || 'tag' }]);
  };

  const handleDraftSubNameChange = (rowId, nextName) => {
    setDraftSubs((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, name: nextName } : row))
    );
  };

  const handleRemoveDraftSub = (rowId) => {
    setDraftSubs((prev) => prev.filter((row) => row.id !== rowId));
    if (activeIconTarget === rowId) {
      setActiveIconTarget('main');
    }
  };

  const handleSelectIcon = (slug) => {
    if (activeDraftSub) {
      setDraftSubs((prev) =>
        prev.map((row) => (row.id === activeDraftSub.id ? { ...row, icon: slug } : row))
      );
    } else {
      setIcon(slug);
    }
  };

  const handleIconSearchKeyDown = (event) => {
    if (event.key === 'Escape' && iconQuery) {
      event.stopPropagation();
      setIconQuery('');
    }
  };

  const handleResetDefault = async () => {
    if (!editingCategory || !isCommon) return;
    setError('');
    setResetting(true);
    try {
      const updatedCat = await apiRequest(
        `/api/v1/finance/categories/${editingCategory.ID}`,
        {
          method: 'PATCH',
          body: { resetDefault: true },
        }
      );
      onSaved?.(updatedCat, 'Category restored to default.');
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to reset category to default.');
    } finally {
      setResetting(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Please enter a category name.');
      return;
    }

    const parsedParentId = parentId ? Number(parentId) : null;
    const validDraftSubs =
      !isEditing && !parsedParentId
        ? draftSubs.filter((row) => row.name.trim().length > 0)
        : [];

    if (validDraftSubs.length > 0) {
      const seenSubNames = new Set();
      for (const row of validDraftSubs) {
        const normalizedSubName = row.name.trim().toLowerCase();
        if (seenSubNames.has(normalizedSubName)) {
          setError(`Duplicate subcategory name "${row.name.trim()}".`);
          return;
        }
        seenSubNames.add(normalizedSubName);
      }
    }

    setSubmitting(true);
    try {
      if (isEditing) {
        let patchBody;
        if (isCommon) {
          patchBody = {
            name: trimmedName,
            icon,
            color,
          };
        } else {
          const hadParent = Boolean(editingCategory.ParentID);
          const clearParent = hadParent && !parsedParentId;
          patchBody = {
            name: trimmedName,
            icon,
            color,
            parentId: parsedParentId,
            clearParent,
          };
        }

        const updatedCat = await apiRequest(
          `/api/v1/finance/categories/${editingCategory.ID}`,
          {
            method: 'PATCH',
            body: patchBody,
          }
        );
        onSaved?.(
          updatedCat,
          isCommon ? `Customized "${trimmedName}".` : `Updated "${trimmedName}".`
        );
      } else {
        const createBody = {
          name: trimmedName,
          type,
          icon,
          color,
          parentId: parsedParentId,
        };
        if (validDraftSubs.length > 0) {
          createBody.subcategories = validDraftSubs.map((row) => ({
            name: row.name.trim(),
            icon: row.icon || icon || 'tag',
            color,
          }));
        }

        const createdCat = await apiRequest('/api/v1/finance/categories', {
          method: 'POST',
          body: createBody,
        });
        const toastMsg =
          validDraftSubs.length > 0
            ? `Created "${trimmedName}" with ${validDraftSubs.length} ${
                validDraftSubs.length === 1 ? 'subcategory' : 'subcategories'
              }.`
            : `Created "${trimmedName}".`;
        onSaved?.(createdCat, toastMsg);
      }
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to save category.');
    } finally {
      setSubmitting(false);
    }
  };

  const modalTitle = isCommon
    ? 'Customize Common Category'
    : isEditing
      ? 'Edit Category'
      : selectedParentObj
        ? 'New Subcategory'
        : 'New Category';

  const modalSubtitle = isCommon
    ? 'Personalize name, icon, or color for your account. Shared defaults stay intact.'
    : isEditing
      ? 'Customize name, icon, color, or parent grouping.'
      : selectedParentObj
        ? `Organize transactions inside ${selectedParentObj.Name}.`
        : 'Create a custom category or subcategory for your ledger.';

  return (
    <Modal
      isOpen={isOpen}
      onClose={isBusy ? undefined : onClose}
      title={modalTitle}
      subtitle={modalSubtitle}
      size="lg"
      stacked={stacked}
      footer={
        <>
          {isCommon && editingCategory?.IsCustomized && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleResetDefault}
              disabled={isBusy}
              style={{ marginRight: 'auto' }}
            >
              {resetting ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Resetting…
                </>
              ) : (
                <>
                  <RotateCcw size={14} />
                  Reset to Default
                </>
              )}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={isBusy}
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            className="btn btn-primary"
            disabled={isBusy}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Saving…
              </>
            ) : isEditing ? (
              'Save Changes'
            ) : selectedParentObj ? (
              'Create Subcategory'
            ) : (
              'Create Category'
            )}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="auth-form" noValidate>
        {/* Live Preview */}
        <div className="category-preview-box">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
            <span className={`category-avatar ${toneClass}`} aria-hidden="true">
              <PreviewIcon size={19} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  flexWrap: 'wrap',
                }}
              >
                <span
                  style={{
                    fontWeight: 600,
                    fontSize: '0.9375rem',
                    color: 'var(--text-main)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {previewName}
                </span>
                {isCommon ? (
                  editingCategory?.IsCustomized ? (
                    <span
                      className="scope-tag scope-tag-custom"
                      title={
                        editingCategory.DefaultName
                          ? `Default: ${editingCategory.DefaultName}`
                          : ''
                      }
                    >
                      Customized
                    </span>
                  ) : (
                    <span className="scope-tag scope-tag-common">Common</span>
                  )
                ) : (
                  <span className="scope-tag scope-tag-personal">Personal</span>
                )}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {type === 'INCOME' ? 'Income' : 'Expense'}
                {selectedParentObj ? ` · Subcategory of ${selectedParentObj.Name}` : ' · Top-level'}
                {isCommon && editingCategory?.DefaultName
                  ? ` · Default: ${editingCategory.DefaultName}`
                  : ''}
              </div>
            </div>
          </div>

          <CategoryBadge
            categoryObject={{
              Name: previewName,
              Icon: icon,
              Color: color,
              Parent: selectedParentObj,
            }}
          />
        </div>

        {error && (
          <div className="modal-callout modal-callout-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="form-row">
          <div className="form-field">
            <span className="field-label">Type</span>
            <div className="segmented-control" role="tablist" aria-label="Category type">
              <button
                type="button"
                role="tab"
                aria-selected={type === 'EXPENSE'}
                className={`segmented-btn ${type === 'EXPENSE' ? 'active' : ''}`}
                onClick={() => handleTypeChange('EXPENSE')}
                disabled={typeLocked || isBusy}
              >
                <ArrowUpRight size={14} />
                Expense
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={type === 'INCOME'}
                className={`segmented-btn ${type === 'INCOME' ? 'active' : ''}`}
                onClick={() => handleTypeChange('INCOME')}
                disabled={typeLocked || isBusy}
              >
                <ArrowDownLeft size={14} />
                Income
              </button>
            </div>
            {typeLocked && (
              <span className="field-hint">
                {isCommon
                  ? 'Common category type cannot be changed.'
                  : isEditing
                    ? 'Category type cannot be changed.'
                    : 'Inherits type from parent category.'}
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor={`${formId}-parent`} className="field-label">
              Parent Category
            </label>
            <select
              id={`${formId}-parent`}
              className="select"
              value={parentId}
              onChange={(event) => handleParentChange(event.target.value)}
              disabled={parentLocked || isBusy}
            >
              <option value="">None — Top-level category</option>
              {eligibleParents.map((parent) => (
                <option key={parent.ID} value={parent.ID}>
                  {parent.Name}
                </option>
              ))}
            </select>
            {isCommon ? (
              <span className="field-hint">Common category hierarchy cannot be changed.</span>
            ) : hasSubcategories ? (
              <span className="field-hint">
                Remove or move its subcategories before nesting this category.
              </span>
            ) : null}
          </div>
        </div>

        <div className="form-field">
          <label htmlFor={`${formId}-name`} className="field-label">
            Name
          </label>
          <input
            id={`${formId}-name`}
            type="text"
            className="input"
            placeholder={
              selectedParentObj
                ? 'e.g. Coffee Shops, Streaming'
                : type === 'INCOME'
                  ? 'e.g. Consulting, Dividends'
                  : 'e.g. Dining, Subscriptions'
            }
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            disabled={isBusy}
            autoFocus
            required
          />
        </div>

        <div className="form-field">
          <span className="field-label">Color</span>
          <div className="color-swatch-row" role="radiogroup" aria-label="Category color">
            {CATEGORY_COLORS.map((entry) => {
              const isSelected = color === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={entry.label}
                  title={entry.label}
                  className={`color-swatch ${entry.toneClass} ${isSelected ? 'active' : ''}`}
                  onClick={() => setColor(entry.id)}
                  disabled={isBusy}
                >
                  {isSelected && (
                    <Check size={14} color="#090d16" strokeWidth={3} aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {canBuildInitialSubs && (
          <div className="form-field">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
                flexWrap: 'wrap',
              }}
            >
              <span className="field-label">Subcategories (Optional)</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleAddDraftSub}
                disabled={isBusy}
              >
                <Plus size={14} />
                Add Subcategory
              </button>
            </div>

            {draftSubs.length > 0 ? (
              <div className="draft-subs-box">
                {draftSubs.map((row, index) => {
                  const RowIcon = getCategoryIcon(row.icon);
                  const isPickingForRow = activeIconTarget === row.id;
                  return (
                    <div key={row.id} className="draft-sub-row">
                      <button
                        type="button"
                        className={`icon-picker-btn ${toneClass} ${
                          isPickingForRow ? 'active' : ''
                        }`}
                        style={{ width: 40, flexShrink: 0 }}
                        onClick={() =>
                          setActiveIconTarget(isPickingForRow ? 'main' : row.id)
                        }
                        disabled={isBusy}
                        aria-pressed={isPickingForRow}
                        aria-label={`Choose icon for subcategory ${index + 1}`}
                        title={
                          isPickingForRow
                            ? 'Picking icon below — click to switch back to main category'
                            : `Click to pick icon for subcategory #${index + 1}`
                        }
                      >
                        <RowIcon size={17} aria-hidden="true" />
                      </button>

                      <input
                        type="text"
                        className="input"
                        placeholder="e.g. Takeout, Coffee, Parking…"
                        aria-label={`Subcategory ${index + 1} name`}
                        value={row.name}
                        onChange={(event) =>
                          handleDraftSubNameChange(row.id, event.target.value)
                        }
                        maxLength={100}
                        disabled={isBusy}
                      />

                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-icon btn-sm"
                        onClick={() => handleRemoveDraftSub(row.id)}
                        disabled={isBusy}
                        aria-label={`Remove subcategory ${index + 1}`}
                        title="Remove subcategory"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <span className="field-hint">
                Add initial subcategories now or create them anytime later.
              </span>
            )}
          </div>
        )}

        <div className="form-field">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              flexWrap: 'wrap',
            }}
          >
            <span className="field-label">Available Icons</span>
            <span className="field-hint tabular-nums">
              Selected: <strong style={{ color: 'var(--text-secondary)' }}>{currentIconLabel}</strong> ·{' '}
              {filteredIcons.length} available {filteredIcons.length === 1 ? 'icon' : 'icons'}
            </span>
          </div>

          {activeDraftSub && (
            <div className="icon-target-banner" role="status">
              <span>
                Picking icon for:{' '}
                <strong>
                  Subcategory #{activeDraftSubIndex + 1}
                  {activeDraftSub.name.trim() ? ` (${activeDraftSub.name.trim()})` : ''}
                </strong>
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setActiveIconTarget('main')}
              >
                Done / Back to Main Category
              </button>
            </div>
          )}

          <div className="icon-filter-bar">
            <div className="category-picker-search">
              <Search size={14} className="category-picker-search-icon" aria-hidden="true" />
              <input
                type="text"
                className="input category-picker-search-input"
                value={iconQuery}
                onChange={(event) => setIconQuery(event.target.value)}
                onKeyDown={handleIconSearchKeyDown}
                placeholder="Search available icons…"
                aria-label="Search available icons"
                disabled={isBusy}
                autoComplete="off"
              />
              {iconQuery && (
                <button
                  type="button"
                  className="category-picker-search-clear"
                  onClick={() => setIconQuery('')}
                  disabled={isBusy}
                  aria-label="Clear icon search"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="icon-group-pills" role="tablist" aria-label="Filter icons by group">
              <button
                type="button"
                role="tab"
                aria-selected={iconGroup === 'ALL'}
                className={`icon-group-pill ${iconGroup === 'ALL' ? 'active' : ''}`}
                onClick={() => setIconGroup('ALL')}
                disabled={isBusy}
              >
                All
              </button>
              {iconGroups.map((groupName) => (
                <button
                  key={groupName}
                  type="button"
                  role="tab"
                  aria-selected={iconGroup === groupName}
                  className={`icon-group-pill ${iconGroup === groupName ? 'active' : ''}`}
                  onClick={() => setIconGroup(groupName)}
                  disabled={isBusy}
                >
                  {groupName}
                </button>
              ))}
            </div>
          </div>

          {filteredIcons.length > 0 ? (
            <div className="icon-picker-grid" role="radiogroup" aria-label="Category icon">
              {filteredIcons.map((item) => {
                const ItemIcon = item.Icon;
                const isSelected = currentTargetIcon === item.slug;
                const fullTitle = `${item.label} (${item.groupName})`;
                return (
                  <button
                    key={item.slug}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    aria-label={fullTitle}
                    title={fullTitle}
                    className={`icon-picker-btn ${isSelected ? `active ${toneClass}` : ''}`}
                    onClick={() => handleSelectIcon(item.slug)}
                    disabled={isBusy}
                  >
                    <ItemIcon size={18} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              style={{
                padding: '0.9rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(9, 13, 22, 0.55)',
                border: '1px solid var(--border-subtle)',
                fontSize: '0.8125rem',
                color: 'var(--text-muted)',
                textAlign: 'center',
              }}
            >
              No icons match &ldquo;{iconQuery.trim()}&rdquo;
              {iconGroup !== 'ALL' ? ` in ${iconGroup}` : ''}.
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}
