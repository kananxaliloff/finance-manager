import { ChevronRight } from 'lucide-react';
import { getCategoryIcon, getCategoryToneClass } from '../utils/categories';

function resolveEntry(categoryId, categoryObject, lookup) {
  if (categoryId != null && lookup && lookup.has(categoryId)) {
    return lookup.get(categoryId);
  }

  if (categoryObject?.ID != null && lookup && lookup.has(categoryObject.ID)) {
    return lookup.get(categoryObject.ID);
  }

  if (categoryObject && categoryObject.Name) {
    const parent =
      categoryObject.Parent ||
      (categoryObject.ParentID != null && lookup?.get(categoryObject.ParentID)?.category) ||
      null;
    const color = categoryObject.Color || parent?.Color || 'indigo';
    const iconSlug = categoryObject.Icon || parent?.Icon || 'tag';
    const Icon = getCategoryIcon(iconSlug);

    return {
      category: categoryObject,
      parent,
      label: categoryObject.Name,
      fullLabel: parent?.Name ? `${parent.Name} › ${categoryObject.Name}` : categoryObject.Name,
      toneClass: getCategoryToneClass(color),
      Icon,
    };
  }

  return null;
}

export default function CategoryBadge({
  categoryId = null,
  categoryObject = null,
  lookup = null,
  compact = false,
  showEmpty = false,
}) {
  const entry = resolveEntry(categoryId, categoryObject, lookup);

  if (!entry) {
    if (!showEmpty) return null;
    return (
      <span className="category-badge category-badge-empty">
        <span>Uncategorized</span>
      </span>
    );
  }

  const { category, parent, fullLabel, toneClass, Icon } = entry;

  return (
    <span className={`category-badge ${toneClass}`} title={fullLabel}>
      <Icon size={12} aria-hidden="true" />
      {!compact && parent?.Name && (
        <>
          <span className="category-badge-parent">{parent.Name}</span>
          <ChevronRight size={11} className="category-badge-sep" aria-hidden="true" />
        </>
      )}
      <span>{category.Name}</span>
    </span>
  );
}
