import {
  Utensils, ShoppingBasket, Home, Building2, Bus, Fuel, Car, HeartPulse,
  GraduationCap, Gamepad2, ShoppingBag, Repeat, Shield, Receipt, Briefcase,
  User, CreditCard, CircleEllipsis, Wallet, Laptop, TrendingUp, RotateCcw,
  PlusCircle, Banknote, Landmark, PiggyBank, CircleDollarSign, Smartphone,
  Plane, Dog, Gift, Dumbbell, Coffee, Wifi, Zap, Droplets, Wrench, Baby,
  BookOpen, Music, Film, Ticket, Crown, HandCoins, Users, Sparkles, Target,
  CalendarClock, Tags, ChartPie, ArrowLeftRight, Settings, LayoutDashboard,
  ChartColumnIncreasing, Menu, X, Plus, Search, Filter, ChevronDown,
  ChevronLeft, ChevronRight, ChevronUp, ArrowUpRight, ArrowDownRight,
  ArrowDownLeft, ArrowUp, ArrowDown, Bell, LogOut, Moon, Sun, MoreHorizontal, Pencil,
  Trash2, Check, CircleCheck, CircleAlert, CircleX, Clock, CalendarDays,
  Copy, Download, Upload, Eye, EyeOff, Link2, Unlink, HomeIcon, FolderOpen,
  Layers, ListFilter, SlidersHorizontal, Info, Loader2, RefreshCw, WalletCards,
  BadgeCheck, ShieldCheck, Globe, Server, KeyRound, Database, FileSpreadsheet,
  CircleHelp, PanelLeftClose, PanelLeftOpen, ArrowRight, MoveRight, Equal,
  Split, UsersRound, ReceiptText, Flame, Gauge, Printer, Palette
} from 'lucide-react';

const ICONS = {
  utensils: Utensils,
  'shopping-basket': ShoppingBasket,
  home: Home,
  'building-2': Building2,
  bus: Bus,
  fuel: Fuel,
  car: Car,
  'heart-pulse': HeartPulse,
  'graduation-cap': GraduationCap,
  'gamepad-2': Gamepad2,
  'shopping-bag': ShoppingBag,
  repeat: Repeat,
  shield: Shield,
  receipt: Receipt,
  briefcase: Briefcase,
  user: User,
  'credit-card': CreditCard,
  'circle-ellipsis': CircleEllipsis,
  wallet: Wallet,
  laptop: Laptop,
  'trending-up': TrendingUp,
  'rotate-ccw': RotateCcw,
  'plus-circle': PlusCircle,
  banknote: Banknote,
  landmark: Landmark,
  'piggy-bank': PiggyBank,
  'circle-dollar-sign': CircleDollarSign,
  smartphone: Smartphone,
  plane: Plane,
  dog: Dog,
  gift: Gift,
  dumbbell: Dumbbell,
  coffee: Coffee,
  wifi: Wifi,
  zap: Zap,
  droplets: Droplets,
  wrench: Wrench,
  baby: Baby,
  'book-open': BookOpen,
  music: Music,
  film: Film,
  ticket: Ticket,
  crown: Crown,
  'hand-coins': HandCoins,
  users: Users,
  sparkles: Sparkles,
  target: Target,
  'calendar-clock': CalendarClock,
  tags: Tags,
  'chart-pie': ChartPie,
  'arrow-left-right': ArrowLeftRight
};

export function CategoryIcon({ name, size = 18, strokeWidth = 1.9, ...props }) {
  const Component = ICONS[name] || CircleEllipsis;
  return <Component size={size} strokeWidth={strokeWidth} {...props} />;
}

export function AccountIcon({ type, size = 18, ...props }) {
  const map = {
    checking: Landmark,
    savings: PiggyBank,
    cash: Wallet,
    credit_card: CreditCard,
    investment: TrendingUp,
    other: CircleDollarSign
  };
  const Component = map[type] || Wallet;
  return <Component size={size} {...props} />;
}

export const iconNames = Object.keys(ICONS);

export {
  Menu, X, Plus, Search, Filter, ChevronDown, ChevronLeft, ChevronRight,
  ChevronUp, ArrowUpRight, ArrowDownRight, ArrowDownLeft, ArrowUp, ArrowDown, Bell, LogOut,
  Moon, Sun, MoreHorizontal, Pencil, Trash2, Check, CircleCheck, CircleAlert,
  CircleX, Clock, CalendarDays, Copy, Download, Upload, Eye, EyeOff, Link2,
  Unlink, FolderOpen, Layers, ListFilter, SlidersHorizontal, Info, Loader2,
  RefreshCw, WalletCards, BadgeCheck, ShieldCheck, Globe, Server, KeyRound,
  Database, FileSpreadsheet, CircleHelp, PanelLeftClose, PanelLeftOpen,
  ArrowRight, MoveRight, Equal, Split, UsersRound, ReceiptText, Settings,
  LayoutDashboard, ChartColumnIncreasing, ArrowLeftRight, HandCoins, Users,
  User, Sparkles, Target, Tags, ChartPie, CalendarClock, CreditCard, Wallet,
  TrendingUp, Shield, Repeat, Flame, Gauge, Landmark, PiggyBank, Receipt,
  RotateCcw, Printer, Palette
};
