import type { ReactNode, SVGProps } from 'react';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> { size?: number; title?: string }

function make(path: ReactNode) {
  return function Icon({ size = 20, title, ...rest }: IconProps) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title} focusable="false" {...rest}>
        {path}
      </svg>
    );
  };
}

export const CartIcon = make(<><path d="M3 4h2l2.2 11h10.6L20 7H6" /><circle cx="9" cy="20" r="1.4" /><circle cx="17" cy="20" r="1.4" /></>);
export const MenuIcon = make(<path d="M4 7h16M4 12h16M4 17h16" />);
export const CloseIcon = make(<path d="M6 6l12 12M18 6L6 18" />);
export const CheckIcon = make(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const ChevronDownIcon = make(<path d="M6 9l6 6 6-6" />);
export const ChevronUpIcon = make(<path d="M6 15l6-6 6 6" />);
export const ChevronLeftIcon = make(<path d="M15 6l-6 6 6 6" />);
export const ChevronRightIcon = make(<path d="M9 6l6 6-6 6" />);
export const PlusIcon = make(<path d="M12 5v14M5 12h14" />);
export const MinusIcon = make(<path d="M5 12h14" />);
export const SearchIcon = make(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>);
export const UserIcon = make(<><circle cx="12" cy="8" r="4" /><path d="M4 20c1-4 4-6 8-6s7 2 8 6" /></>);
export const SunIcon = make(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19" /></>);
export const MoonIcon = make(<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5Z" />);
export const PhoneIcon = make(<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1Z" />);
export const MailIcon = make(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>);
export const MapPinIcon = make(<><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.800 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>);
export const ClockIcon = make(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const StarIcon = make(<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.900 1-6.100L3.200 9.500l6.100-.9L12 3Z" />);
export const LeafIcon = make(<path d="M5 19C5 10 10 5 20 4c0 10-5 15-14 15m0 0c1-4 4-7 8-9" />);
export const TruckIcon = make(<><path d="M2 6h11v10H2zM13 9h4l3 3v4h-7" /><circle cx="7" cy="18" r="1.6" /><circle cx="17" cy="18" r="1.6" /></>);
export const BagIcon = make(<><path d="M5 8h14l-1 12H6L5 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>);
export const ChatIcon = make(<path d="M4 5h16v11H9l-5 4V5Z" />);
export const SendIcon = make(<path d="M4 12L20 4l-6 16-3-7-7-1Z" />);
export const AlertIcon = make(<><path d="M12 3l10 18H2L12 3Z" /><path d="M12 10v5M12 18v.5" /></>);
export const InfoIcon = make(<><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.500v.5" /></>);
export const TrashIcon = make(<><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></>);
export const CalendarIcon = make(<><rect x="3.500" y="5" width="17" height="15" rx="2" /><path d="M3.500 10h17M8 3v4M16 3v4" /></>);
export const EyeIcon = make(<><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>);
export const EyeOffIcon = make(<path d="M3 3l18 18M10.500 6.200A9 9 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.200 3.800M6.600 7.600A17 17 0 0 0 2 12s4 7 10 7c1.600 0 3-.4 4.300-1M9.900 9.900a3 3 0 0 0 4.200 4.200" />);
export const FilterIcon = make(<path d="M3 5h18l-7 8v6l-4-2v-4L3 5Z" />);
export const GridIcon = make(<><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>);
export const ListIcon = make(<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />);
export const ExternalIcon = make(<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5" />);
export const LogoutIcon = make(<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />);
export const PackageIcon = make(<path d="M3 7l9-4 9 4v10l-9 4-9-4V7Zm0 0l9 4m0 0l9-4m-9 4v10" />);
export const ReceiptIcon = make(<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6M9 12h6" />);
export const SparkleIcon = make(<path d="M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800L12 3Zm7 11l.8 2.200L22 17l-2.200.8L19 20l-.8-2.200L16 17l2.200-.8L19 14Z" />);
export const HeartIcon = make(<path d="M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.800A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11Z" />);
export const UtensilsIcon = make(<path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v6a2 2 0 0 1-2 2M17 21V3c-2 1-3 4-3 8h3" />);
export const ShieldIcon = make(<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6l8-3Zm-3 9l2.500 2.500L16 10" />);
export const SettingsIcon = make(<><circle cx="12" cy="12" r="3" /><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M18.400 5.600l-1.800 1.800M7.400 16.600l-1.800 1.800" /></>);
export const UndoIcon = make(<path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10" />);
export const BellIcon = make(<path d="M6 17V11a6 6 0 0 1 12 0v6l1.500 2H4.500L6 17Zm4 4h4" />);
export const ImageIcon = make(<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.800" /><path d="M21 16l-5-5-9 9" /></>);
export const UsersIcon = make(<><circle cx="9" cy="8" r="3.500" /><path d="M2.500 20c.800-3.500 3.200-5.500 6.500-5.500s5.700 2 6.500 5.500M16 5a3.500 3.500 0 0 1 0 6.500M18 14.800c1.800.700 3 2.400 3.500 5.200" /></>);
export const InboxIcon = make(<path d="M3 13l3-8h12l3 8v6H3v-6Zm0 0h5l1 3h6l1-3h5" />);
export const HistoryIcon = make(<><path d="M4 12a8 8 0 1 0 2.500-5.800M4 4v4h4" /><path d="M12 8v4l3 2" /></>);
export const GripIcon = make(<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth={3} />);
export const HelpIcon = make(<><circle cx="12" cy="12" r="9" /><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.400-1 .900-1 1.700M12 17h.01" /></>);
export const PrintIcon = make(<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7v-7Z" />);
export const DownloadIcon = make(<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" />);
export const EditIcon = make(<path d="M4 20h4L19 9l-4-4L4 16v4Zm9-13l4 4" />);
export const DashboardIcon = make(<path d="M4 20V10m6 10V4m6 16v-7m4 7H2" />);

/** Icons editors can choose for homepage sections (HomeContent stores the kebab-case key). */
export const ICON_BY_KEY: Record<string, (p: IconProps) => ReactNode> = {
  leaf: LeafIcon, truck: TruckIcon, bag: BagIcon, cart: CartIcon, clock: ClockIcon, star: StarIcon, heart: HeartIcon, utensils: UtensilsIcon, shield: ShieldIcon,
  phone: PhoneIcon, mail: MailIcon, 'map-pin': MapPinIcon, calendar: CalendarIcon, chat: ChatIcon, package: PackageIcon, receipt: ReceiptIcon, sparkle: SparkleIcon, check: CheckIcon, user: UserIcon,
};
export function KeyIcon({ name, ...props }: IconProps & { name: string }) {
  const Cmp = ICON_BY_KEY[name] ?? SparkleIcon;
  return <>{Cmp(props)}</>;
}
