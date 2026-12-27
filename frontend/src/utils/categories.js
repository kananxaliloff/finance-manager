import {
  ShoppingCart,
  Apple,
  Croissant,
  CupSoda,
  Utensils,
  Coffee,
  Bike,
  Pizza,
  Home,
  Key,
  Zap,
  Building,
  Lamp,
  Hammer,
  Phone,
  Smartphone,
  Wifi,
  Cloud,
  Receipt,
  CreditCard,
  Percent,
  Landmark,
  Shield,
  Car,
  Fuel,
  Wrench,
  CircleParking,
  Train,
  CarTaxiFront,
  Bus,
  Shirt,
  Watch,
  Laptop,
  ShoppingBag,
  Sparkles,
  Droplets,
  Scissors,
  HeartPulse,
  Pill,
  Stethoscope,
  Smile,
  Thermometer,
  Dumbbell,
  Trophy,
  Footprints,
  Flame,
  Film,
  Tv,
  Ticket,
  Wine,
  Gamepad2,
  PawPrint,
  Bone,
  Gift,
  HeartHandshake,
  Users,
  GraduationCap,
  Book,
  School,
  Plane,
  Bed,
  Compass,
  Briefcase,
  Banknote,
  Award,
  Clock,
  Store,
  TrendingUp,
  Coins,
  RotateCcw,
  Tag,
  Package,
  Music,
  Baby,
  PiggyBank,
  Scale,
} from 'lucide-react';

const RAW_CATEGORY_ICONS = [
  // Food & Dining
  { slug: 'shopping-cart', label: 'Groceries', groupName: 'Food & Dining', Icon: ShoppingCart },
  { slug: 'apple', label: 'Produce', groupName: 'Food & Dining', Icon: Apple },
  { slug: 'croissant', label: 'Bakery', groupName: 'Food & Dining', Icon: Croissant },
  { slug: 'cup-soda', label: 'Drinks', groupName: 'Food & Dining', Icon: CupSoda },
  { slug: 'utensils', label: 'Dining', groupName: 'Food & Dining', Icon: Utensils },
  { slug: 'coffee', label: 'Coffee', groupName: 'Food & Dining', Icon: Coffee },
  { slug: 'bike', label: 'Delivery', groupName: 'Food & Dining', Icon: Bike },
  { slug: 'pizza', label: 'Fast Food', groupName: 'Food & Dining', Icon: Pizza },
  // Housing & Bills
  { slug: 'home', label: 'Home', groupName: 'Housing & Bills', Icon: Home },
  { slug: 'key', label: 'Rent', groupName: 'Housing & Bills', Icon: Key },
  { slug: 'zap', label: 'Utilities', groupName: 'Housing & Bills', Icon: Zap },
  { slug: 'building', label: 'Building', groupName: 'Housing & Bills', Icon: Building },
  { slug: 'lamp', label: 'Furniture', groupName: 'Housing & Bills', Icon: Lamp },
  { slug: 'hammer', label: 'Repairs', groupName: 'Housing & Bills', Icon: Hammer },
  { slug: 'phone', label: 'Phone', groupName: 'Housing & Bills', Icon: Phone },
  { slug: 'smartphone', label: 'Mobile', groupName: 'Housing & Bills', Icon: Smartphone },
  { slug: 'wifi', label: 'Internet', groupName: 'Housing & Bills', Icon: Wifi },
  { slug: 'cloud', label: 'Cloud', groupName: 'Housing & Bills', Icon: Cloud },
  { slug: 'receipt', label: 'Bills', groupName: 'Housing & Bills', Icon: Receipt },
  // Transport
  { slug: 'car', label: 'Car', groupName: 'Transport', Icon: Car },
  { slug: 'fuel', label: 'Fuel', groupName: 'Transport', Icon: Fuel },
  { slug: 'wrench', label: 'Maintenance', groupName: 'Transport', Icon: Wrench },
  { slug: 'circle-parking', label: 'Parking', groupName: 'Transport', Icon: CircleParking },
  { slug: 'train', label: 'Transit', groupName: 'Transport', Icon: Train },
  { slug: 'car-taxi-front', label: 'Taxi', groupName: 'Transport', Icon: CarTaxiFront },
  { slug: 'bus', label: 'Bus', groupName: 'Transport', Icon: Bus },
  // Shopping & Care
  { slug: 'shirt', label: 'Clothing', groupName: 'Shopping & Care', Icon: Shirt },
  { slug: 'watch', label: 'Accessories', groupName: 'Shopping & Care', Icon: Watch },
  { slug: 'laptop', label: 'Tech', groupName: 'Shopping & Care', Icon: Laptop },
  { slug: 'shopping-bag', label: 'Shopping', groupName: 'Shopping & Care', Icon: ShoppingBag },
  { slug: 'sparkles', label: 'Beauty', groupName: 'Shopping & Care', Icon: Sparkles },
  { slug: 'droplets', label: 'Skincare', groupName: 'Shopping & Care', Icon: Droplets },
  { slug: 'scissors', label: 'Barber', groupName: 'Shopping & Care', Icon: Scissors },
  // Health & Fitness
  { slug: 'heart-pulse', label: 'Health', groupName: 'Health & Fitness', Icon: HeartPulse },
  { slug: 'pill', label: 'Pharmacy', groupName: 'Health & Fitness', Icon: Pill },
  { slug: 'stethoscope', label: 'Doctor', groupName: 'Health & Fitness', Icon: Stethoscope },
  { slug: 'smile', label: 'Dental', groupName: 'Health & Fitness', Icon: Smile },
  { slug: 'thermometer', label: 'Lab / Clinic', groupName: 'Health & Fitness', Icon: Thermometer },
  { slug: 'dumbbell', label: 'Fitness', groupName: 'Health & Fitness', Icon: Dumbbell },
  { slug: 'trophy', label: 'Sports', groupName: 'Health & Fitness', Icon: Trophy },
  { slug: 'footprints', label: 'Running', groupName: 'Health & Fitness', Icon: Footprints },
  { slug: 'flame', label: 'Active', groupName: 'Health & Fitness', Icon: Flame },
  // Leisure & Social
  { slug: 'film', label: 'Movies', groupName: 'Leisure & Social', Icon: Film },
  { slug: 'tv', label: 'Streaming', groupName: 'Leisure & Social', Icon: Tv },
  { slug: 'ticket', label: 'Events', groupName: 'Leisure & Social', Icon: Ticket },
  { slug: 'wine', label: 'Nightlife', groupName: 'Leisure & Social', Icon: Wine },
  { slug: 'gamepad-2', label: 'Gaming', groupName: 'Leisure & Social', Icon: Gamepad2 },
  { slug: 'music', label: 'Music', groupName: 'Leisure & Social', Icon: Music },
  { slug: 'paw-print', label: 'Pets', groupName: 'Leisure & Social', Icon: PawPrint },
  { slug: 'bone', label: 'Pet Food', groupName: 'Leisure & Social', Icon: Bone },
  { slug: 'gift', label: 'Gifts', groupName: 'Leisure & Social', Icon: Gift },
  { slug: 'heart-handshake', label: 'Charity', groupName: 'Leisure & Social', Icon: HeartHandshake },
  { slug: 'users', label: 'Friends', groupName: 'Leisure & Social', Icon: Users },
  { slug: 'baby', label: 'Family', groupName: 'Leisure & Social', Icon: Baby },
  // Education & Travel
  { slug: 'graduation-cap', label: 'Education', groupName: 'Education & Travel', Icon: GraduationCap },
  { slug: 'book', label: 'Books', groupName: 'Education & Travel', Icon: Book },
  { slug: 'school', label: 'Tuition', groupName: 'Education & Travel', Icon: School },
  { slug: 'plane', label: 'Travel', groupName: 'Education & Travel', Icon: Plane },
  { slug: 'bed', label: 'Hotel', groupName: 'Education & Travel', Icon: Bed },
  { slug: 'compass', label: 'Explore', groupName: 'Education & Travel', Icon: Compass },
  // Finance & Income
  { slug: 'credit-card', label: 'Card Fee', groupName: 'Finance & Income', Icon: CreditCard },
  { slug: 'percent', label: 'Interest', groupName: 'Finance & Income', Icon: Percent },
  { slug: 'landmark', label: 'Bank', groupName: 'Finance & Income', Icon: Landmark },
  { slug: 'shield', label: 'Insurance', groupName: 'Finance & Income', Icon: Shield },
  { slug: 'briefcase', label: 'Salary', groupName: 'Finance & Income', Icon: Briefcase },
  { slug: 'banknote', label: 'Cash Income', groupName: 'Finance & Income', Icon: Banknote },
  { slug: 'award', label: 'Bonus', groupName: 'Finance & Income', Icon: Award },
  { slug: 'clock', label: 'Overtime', groupName: 'Finance & Income', Icon: Clock },
  { slug: 'store', label: 'Business', groupName: 'Finance & Income', Icon: Store },
  { slug: 'trending-up', label: 'Investments', groupName: 'Finance & Income', Icon: TrendingUp },
  { slug: 'coins', label: 'Dividends', groupName: 'Finance & Income', Icon: Coins },
  { slug: 'rotate-ccw', label: 'Refund', groupName: 'Finance & Income', Icon: RotateCcw },
  { slug: 'scale', label: 'Balance Adjustment', groupName: 'Finance & Income', Icon: Scale },
  { slug: 'piggy-bank', label: 'Savings', groupName: 'Finance & Income', Icon: PiggyBank },
  { slug: 'tag', label: 'General', groupName: 'Finance & Income', Icon: Tag },
  { slug: 'package', label: 'Package', groupName: 'Finance & Income', Icon: Package },
];

export const CATEGORY_ICONS = RAW_CATEGORY_ICONS.map((entry, index) => ({
  ...entry,
  sortOrder: index + 1,
}));

const ICON_MAP = new Map(CATEGORY_ICONS.map((entry) => [entry.slug, entry.Icon]));
const FALLBACK_ICON_META = new Map(CATEGORY_ICONS.map((entry) => [entry.slug, entry]));

export function getCategoryIcon(slug) {
  if (!slug) return Tag;
  return ICON_MAP.get(slug) || Tag;
}

export function mergeAvailableIcons(dbIcons = []) {
  if (!Array.isArray(dbIcons) || dbIcons.length === 0) {
    return CATEGORY_ICONS;
  }

  const normalized = [];
  const seen = new Set();

  dbIcons.forEach((row, index) => {
    if (!row) return;
    const rawSlug = row.Slug ?? row.slug;
    if (!rawSlug) return;
    const slug = String(rawSlug).trim();
    if (!slug || seen.has(slug)) return;
    seen.add(slug);

    const fallback = FALLBACK_ICON_META.get(slug);
    const label = String(row.Label ?? row.label ?? fallback?.label ?? slug).trim() || slug;
    const groupName =
      String(row.GroupName ?? row.groupName ?? fallback?.groupName ?? 'General').trim() ||
      'General';
    const rawSort = row.SortOrder ?? row.sortOrder;
    const sortOrder = Number.isFinite(Number(rawSort))
      ? Number(rawSort)
      : fallback?.sortOrder ?? index + 1;

    normalized.push({
      slug,
      label,
      groupName,
      sortOrder,
      Icon: getCategoryIcon(slug),
    });
  });

  if (normalized.length === 0) {
    return CATEGORY_ICONS;
  }

  normalized.sort((a, b) => a.sortOrder - b.sortOrder);
  return normalized;
}

export const CATEGORY_COLORS = [
  { id: 'emerald', label: 'Emerald', toneClass: 'cat-tone-emerald' },
  { id: 'sky', label: 'Sky', toneClass: 'cat-tone-sky' },
  { id: 'violet', label: 'Violet', toneClass: 'cat-tone-violet' },
  { id: 'amber', label: 'Amber', toneClass: 'cat-tone-amber' },
  { id: 'rose', label: 'Rose', toneClass: 'cat-tone-rose' },
  { id: 'indigo', label: 'Indigo', toneClass: 'cat-tone-indigo' },
  { id: 'cyan', label: 'Cyan', toneClass: 'cat-tone-cyan' },
  { id: 'orange', label: 'Orange', toneClass: 'cat-tone-orange' },
  { id: 'pink', label: 'Pink', toneClass: 'cat-tone-pink' },
  { id: 'slate', label: 'Slate', toneClass: 'cat-tone-slate' },
];

const COLOR_MAP = new Map(CATEGORY_COLORS.map((entry) => [entry.id, entry.toneClass]));

export function getCategoryToneClass(color) {
  if (!color) return 'cat-tone-indigo';
  return COLOR_MAP.get(String(color).toLowerCase()) || 'cat-tone-indigo';
}

export function getCategoryScope(cat) {
  if (!cat) return 'PERSONAL';
  if (cat.Scope === 'COMMON' || cat.Scope === 'PERSONAL') return cat.Scope;
  return cat.IsSystem ? 'COMMON' : 'PERSONAL';
}

export function filterVisibleCategories(categoriesTree = []) {
  if (!Array.isArray(categoriesTree)) return [];

  return categoriesTree
    .filter((cat) => cat && !cat.IsHidden)
    .map((cat) => ({
      ...cat,
      Subcategories: Array.isArray(cat.Subcategories)
        ? cat.Subcategories.filter((sub) => sub && !sub.IsHidden)
        : [],
    }));
}

export function buildCategoryLookup(categoriesTree = []) {
  const lookup = new Map();
  if (!Array.isArray(categoriesTree)) return lookup;

  for (const parent of categoriesTree) {
    if (!parent || parent.ID == null) continue;
    const parentColor = parent.Color || 'indigo';
    const parentToneClass = getCategoryToneClass(parentColor);
    const parentIconSlug = parent.Icon || 'tag';

    lookup.set(parent.ID, {
      category: parent,
      parent: null,
      label: parent.Name || 'Untitled',
      fullLabel: parent.Name || 'Untitled',
      color: parentColor,
      toneClass: parentToneClass,
      iconSlug: parentIconSlug,
      Icon: getCategoryIcon(parentIconSlug),
      scope: parent.Scope || (parent.IsSystem ? 'COMMON' : 'PERSONAL'),
      isCustomized: Boolean(parent.IsCustomized),
      defaultName: parent.DefaultName || '',
      isHidden: Boolean(parent.IsHidden),
    });

    if (Array.isArray(parent.Subcategories)) {
      for (const sub of parent.Subcategories) {
        if (!sub || sub.ID == null) continue;
        const subColor = sub.Color || parentColor;
        const subToneClass = getCategoryToneClass(subColor);
        const subIconSlug = sub.Icon || parentIconSlug;

        lookup.set(sub.ID, {
          category: sub,
          parent,
          label: sub.Name || 'Untitled',
          fullLabel: `${parent.Name} › ${sub.Name}`,
          color: subColor,
          toneClass: subToneClass,
          iconSlug: subIconSlug,
          Icon: getCategoryIcon(subIconSlug),
          scope: sub.Scope || (sub.IsSystem ? 'COMMON' : 'PERSONAL'),
          isCustomized: Boolean(sub.IsCustomized),
          defaultName: sub.DefaultName || '',
          isHidden: Boolean(sub.IsHidden),
        });
      }
    }
  }

  return lookup;
}
