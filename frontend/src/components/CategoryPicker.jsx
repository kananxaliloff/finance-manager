import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import {
  filterVisibleCategories,
  getCategoryIcon,
  getCategoryToneClass,
} from '../utils/categories';

export default function CategoryPicker({
  categories = [],
  type = 'EXPENSE',
  value = null,
  onChange,
  disabled = false,
  isOpen = true,
  onAddCategory,
  onAddSubcategory,
}) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    setQuery('');
  }, [type, isOpen]);

  const topLevel = useMemo(
    () =>
      filterVisibleCategories(categories).filter(
        (cat) => cat && cat.Type === type && !cat.ParentID
      ),
    [categories, type]
  );

  const showSearch = topLevel.length > 6;
  const trimmedQuery = showSearch ? query.trim() : '';
  const normalizedQuery = trimmedQuery.toLowerCase();

  const selectedId = value != null && value !== '' ? Number(value) : null;
  const prevSelectedIdRef = useRef(selectedId);

  useEffect(() => {
    if (selectedId != null && selectedId !== prevSelectedIdRef.current) {
      setQuery('');
    }
    prevSelectedIdRef.current = selectedId;
  }, [selectedId]);

  const activeParent = useMemo(() => {
    if (selectedId == null) return null;
    for (const parent of topLevel) {
      if (Number(parent.ID) === selectedId) return parent;
      if (
        Array.isArray(parent.Subcategories) &&
        parent.Subcategories.some((sub) => Number(sub.ID) === selectedId)
      ) {
        return parent;
      }
    }
    return null;
  }, [topLevel, selectedId]);

  const subcategories = useMemo(
    () =>
      (Array.isArray(activeParent?.Subcategories) ? activeParent.Subcategories : []).filter(
        (sub) => sub && !sub.IsHidden
      ),
    [activeParent]
  );

  const searchMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    const results = [];

    for (const parent of topLevel) {
      const parentName = String(parent.Name || '');
      if (parentName.toLowerCase().includes(normalizedQuery)) {
        results.push({
          key: `p-${parent.ID}`,
          id: parent.ID,
          label: parentName,
          iconSlug: parent.Icon,
          color: parent.Color,
        });
      }

      if (Array.isArray(parent.Subcategories)) {
        for (const sub of parent.Subcategories) {
          if (!sub || sub.IsHidden) continue;
          const subName = String(sub.Name || '');
          if (subName.toLowerCase().includes(normalizedQuery)) {
            results.push({
              key: `s-${sub.ID}`,
              id: sub.ID,
              label: `${parentName} › ${subName}`,
              iconSlug: sub.Icon || parent.Icon,
              color: sub.Color || parent.Color,
            });
          }
        }
      }
    }

    return results;
  }, [topLevel, normalizedQuery]);

  const handleSelect = (nextId) => {
    if (disabled) return;
    onChange?.(nextId);
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === 'Escape' && query) {
      event.stopPropagation();
      setQuery('');
    }
  };

  const renderAddCategoryChip = () => {
    if (!onAddCategory) return null;
    return (
      <button
        type="button"
        className="category-chip category-chip-add"
        onClick={() => onAddCategory(trimmedQuery)}
        disabled={disabled}
      >
        <Plus size={14} aria-hidden="true" />
        <span>{trimmedQuery ? `Create "${trimmedQuery}"` : 'New Category'}</span>
      </button>
    );
  };

  return (
    <div
      className="category-picker"
      role="group"
      aria-label={`${type === 'INCOME' ? 'Income' : 'Expense'} category`}
    >
      {showSearch && (
        <div className="category-picker-search">
          <Search size={14} className="category-picker-search-icon" aria-hidden="true" />
          <input
            type="text"
            className="input category-picker-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search category or subcategory (e.g. Wolt, taxi, fee)…"
            aria-label={`Search ${type === 'INCOME' ? 'income' : 'expense'} categories`}
            disabled={disabled}
            autoComplete="off"
          />
          {query && (
            <button
              type="button"
              className="category-picker-search-clear"
              onClick={() => setQuery('')}
              disabled={disabled}
              aria-label="Clear category search"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {normalizedQuery ? (
        <div className="category-chip-scroll">
          {searchMatches.length > 0 ? (
            <div className="category-chip-grid">
              {searchMatches.map((match) => {
                const Icon = getCategoryIcon(match.iconSlug);
                const toneClass = getCategoryToneClass(match.color);
                const isSelected = selectedId === Number(match.id);

                return (
                  <button
                    key={match.key}
                    type="button"
                    className={`category-chip ${toneClass} ${isSelected ? 'active' : ''}`}
                    onClick={() => handleSelect(match.id)}
                    disabled={disabled}
                    aria-pressed={isSelected}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span>{match.label}</span>
                  </button>
                );
              })}
              {renderAddCategoryChip()}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.45rem' }}>
              <p className="category-search-empty">
                No categories match &ldquo;{trimmedQuery}&rdquo;.
              </p>
              {renderAddCategoryChip()}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="category-chip-scroll">
            <div className="category-chip-grid">
              <button
                type="button"
                className={`category-chip cat-tone-slate ${selectedId == null ? 'active' : ''}`}
                onClick={() => handleSelect(null)}
                disabled={disabled}
                aria-pressed={selectedId == null}
              >
                <span>Uncategorized</span>
              </button>

              {topLevel.map((cat) => {
                const Icon = getCategoryIcon(cat.Icon);
                const toneClass = getCategoryToneClass(cat.Color);
                const isActive =
                  activeParent != null && Number(activeParent.ID) === Number(cat.ID);

                return (
                  <button
                    key={cat.ID}
                    type="button"
                    className={`category-chip ${toneClass} ${isActive ? 'active' : ''}`}
                    onClick={() => handleSelect(cat.ID)}
                    disabled={disabled}
                    aria-pressed={isActive}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span>{cat.Name}</span>
                  </button>
                );
              })}

              {renderAddCategoryChip()}
            </div>
          </div>

          {activeParent && (subcategories.length > 0 || Boolean(onAddSubcategory)) && (
            <div
              className={`subcategory-strip ${getCategoryToneClass(activeParent.Color)}`}
              role="group"
              aria-label={`${activeParent.Name} subcategories`}
            >
              <span className="subcategory-strip-label">{activeParent.Name} subcategories</span>
              <div className="category-chip-grid">
                {subcategories.length > 0 && (
                  <button
                    type="button"
                    className={`category-chip ${getCategoryToneClass(activeParent.Color)} ${
                      selectedId === Number(activeParent.ID) ? 'active' : ''
                    }`}
                    onClick={() => handleSelect(activeParent.ID)}
                    disabled={disabled}
                    aria-pressed={selectedId === Number(activeParent.ID)}
                  >
                    <span>All {activeParent.Name}</span>
                  </button>
                )}

                {subcategories.map((sub) => {
                  const SubIcon = getCategoryIcon(sub.Icon || activeParent.Icon);
                  const subToneClass = getCategoryToneClass(sub.Color || activeParent.Color);
                  const isSubActive = selectedId === Number(sub.ID);

                  return (
                    <button
                      key={sub.ID}
                      type="button"
                      className={`category-chip ${subToneClass} ${isSubActive ? 'active' : ''}`}
                      onClick={() => handleSelect(sub.ID)}
                      disabled={disabled}
                      aria-pressed={isSubActive}
                    >
                      <SubIcon size={14} aria-hidden="true" />
                      <span>{sub.Name}</span>
                    </button>
                  );
                })}

                {onAddSubcategory && (
                  <button
                    type="button"
                    className="category-chip category-chip-add"
                    onClick={() => onAddSubcategory(activeParent)}
                    disabled={disabled}
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>Add Subcategory</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
