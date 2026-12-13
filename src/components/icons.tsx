import type { ReactNode, SVGProps } from 'react';
import type { GameMode, StatusId } from '@/engine/types';

/**
 * The app's icon set: small inline SVGs drawn with the current text colour.
 * They size with the font (1em), so `text-6xl` on a wrapper makes a large
 * icon. Decorative by default (aria-hidden); pass `title` to label one.
 */
export type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & { title?: string };

function icon(paths: ReactNode, opts: { filled?: boolean; flipRtl?: boolean } = {}) {
  function Icon({ title, className, ...rest }: IconProps) {
    return (
      <svg
        viewBox="0 0 24 24"
        width="1em"
        height="1em"
        fill={opts.filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={opts.filled ? 0 : 1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={['inline-block shrink-0 align-[-0.125em]', opts.flipRtl ? 'rtl:-scale-x-100' : '', className ?? ''].join(' ').trim()}
        aria-hidden={title ? undefined : true}
        role={title ? 'img' : undefined}
        focusable="false"
        {...rest}
      >
        {title && <title>{title}</title>}
        {paths}
      </svg>
    );
  }
  return Icon;
}

/* Modes and people */
export const PhoneIcon = icon(<><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M11 18.5h2" /></>);
export const UserIcon = icon(<><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>);
export const UsersIcon = icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8" /></>);
export const UserPlusIcon = icon(<><circle cx="10" cy="8" r="4" /><path d="M3 20.5a7 7 0 0 1 14 0M19 8v6M16 11h6" /></>);
export const LogoutIcon = icon(<path d="M14 4.5h4a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-4M10 16.5L5.5 12 10 7.5M5.5 12H15" />, { flipRtl: true });
export const TrashIcon = icon(<path d="M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6" />);
export const BellIcon = icon(<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />);
export const QrIcon = icon(<><rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1" /><rect x="14" y="3.5" width="6.5" height="6.5" rx="1" /><rect x="3.5" y="14" width="6.5" height="6.5" rx="1" /><path d="M14 14h3v3h-3zM20.5 14v.01M17 20.5h3.5V17M14 20.5h.01" /></>);
export const MicIcon = icon(<><rect x="9" y="2.5" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></>);
export const CrownIcon = icon(<path d="M3.5 8l4.2 3.6L12 5l4.3 6.6L20.5 8l-1.8 10.5H5.3zM5.5 21h13" />);
export const ClipboardIcon = icon(<><rect x="5" y="4" width="14" height="17.5" rx="2" /><path d="M9 2.5h6v3H9zM8.5 11h7M8.5 15h5" /></>);

/* Factions and outcomes */
export const TownIcon = icon(<path d="M3.5 21h17M5 21V9.5l7-5 7 5V21M9.5 21v-5h5v5M9 11.5h.01M12 11.5h.01M15 11.5h.01" />);
export const DaggerIcon = icon(<path d="M21 3l-1.5 5.5-7 7-3-3 7-7zM7.5 11.5l5 5M10 14l-6 6" />);
export const CardsIcon = icon(<><rect x="8" y="3" width="11" height="15" rx="1.8" /><path d="M5.5 6.5L4 7a1.5 1.5 0 0 0-.9 1.9l3.6 10.4a1.5 1.5 0 0 0 1.9.9l5-1.7M13.5 7.5l1 2.2 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z" /></>);
export const TrophyIcon = icon(<path d="M7.5 3.5h9v5a4.5 4.5 0 0 1-9 0zM7.5 5.5H5a2.5 2.5 0 0 0 2.8 4.4M16.5 5.5H19a2.5 2.5 0 0 1-2.8 4.4M12 13v4M8.5 21h7M10 17h4l.5 4h-5z" />);
export const FlagIcon = icon(<path d="M5 21V3.5M5 4.5h11.5l-2.2 4 2.2 4H5" />);

/* Statuses */
export const HeartIcon = icon(<path d="M12 20.5s-8-4.9-8-11A4.5 4.5 0 0 1 12 6.6a4.5 4.5 0 0 1 8 2.9c0 6.1-8 11-8 11z" />, { filled: true });
export const ShieldIcon = icon(<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z" />);
export const SpiralIcon = icon(<path d="M12 12a1.5 1.5 0 0 1 1.5 1.5 3 3 0 0 1-3 3A4.5 4.5 0 0 1 6 12a6 6 0 0 1 6-6 7.5 7.5 0 0 1 7.5 7.5" />);
export const MaskIcon = icon(<path d="M4 5.5c5 1.5 11 1.5 16 0V11c0 5-3.6 9-8 9s-8-4-8-9zM8.5 11.5c.8-.6 1.7-.6 2.5 0M13 11.5c.8-.6 1.7-.6 2.5 0M9.5 15.5c1.5 1.2 3.5 1.2 5 0" />);
export const SkullIcon = icon(<><path d="M12 3a7.5 7.5 0 0 0-7.5 7.5c0 2.6 1.3 4.6 3 5.8V19a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-2.7c1.7-1.2 3-3.2 3-5.8A7.5 7.5 0 0 0 12 3zM10.5 20v-2.5M13.5 20v-2.5" /><circle cx="9" cy="11" r="1.6" /><circle cx="15" cy="11" r="1.6" /></>);
export const CoffinIcon = icon(<path d="M9 2.5h6l3 5-2.5 14h-7L6 7.5zM12 7v7.5M9.5 9.5h5" />);

/* Day and night */
export const MoonIcon = icon(<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />);
export const SunriseIcon = icon(<path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 3.5V8M5 9.5l1.8 1.8M19 9.5l-1.8 1.8M2 14h1.5M20.5 14H22M8.5 21.5h7" />);
export const ChatIcon = icon(<path d="M20.5 11.5c0 4.4-3.8 8-8.5 8-1.3 0-2.5-.3-3.6-.8L3.5 20l1.3-4.2a7.6 7.6 0 0 1-1.3-4.3c0-4.4 3.8-8 8.5-8s8.5 3.6 8.5 8z" />, { flipRtl: true });
export const ScalesIcon = icon(<path d="M12 3.5v17M7.5 20.5h9M5 6.5h14M5 6.5L2.5 13h5zM19 6.5L16.5 13h5zM2.5 13a2.5 2.2 0 0 0 5 0M16.5 13a2.5 2.2 0 0 0 5 0" />);
export const HourglassIcon = icon(<path d="M6.5 3h11M6.5 21h11M7.5 3v3.5L12 12l4.5-5.5V3M7.5 21v-3.5L12 12l4.5 5.5V21" />);

/* Actions and controls */
export const PlayIcon = icon(<path d="M7 4.5v15l12-7.5z" />, { filled: true, flipRtl: true });
export const PauseIcon = icon(<path d="M8 5v14M16 5v14" />);
export const SkipIcon = icon(<path d="M5 5l10 7-10 7zM19 5v14" />, { flipRtl: true });
export const StopIcon = icon(<rect x="5.5" y="5.5" width="13" height="13" rx="1.5" />);
export const RepeatIcon = icon(<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4.5V11h-6.5" />);
export const CheckIcon = icon(<path d="M4.5 12.5l5 5L20 7" />);
export const CloseIcon = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const DiceIcon = icon(<><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" /><circle cx="15.5" cy="8.5" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="8.5" cy="15.5" r="1.3" fill="currentColor" /><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor" /></>);
export const SparklesIcon = icon(<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />);
export const LinkIcon = icon(<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />);
export const EyeIcon = icon(<><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>);
export const LockIcon = icon(<><rect x="4.5" y="10.5" width="15" height="10.5" rx="2" /><path d="M8 10.5v-3a4 4 0 0 1 8 0v3" /></>);
export const BookIcon = icon(<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5zM4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3" />);
export const SlidersIcon = icon(<><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>);
export const BulbIcon = icon(<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" />);
export const MailIcon = icon(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 6.5L12 13l8.5-6.5" /></>);
export const CameraIcon = icon(<><path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></>);
export const DoorIcon = icon(<path d="M5 21V4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21M3 21h18M15 12h.01" />);
export const SearchOffIcon = icon(<><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21M8.5 8.5l4 4M12.5 8.5l-4 4" /></>);
export const VolumeIcon = icon(<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />, { flipRtl: true });
export const MuteIcon = icon(<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5" />, { flipRtl: true });
export const VibrateIcon = icon(<><rect x="8" y="4" width="8" height="16" rx="1.8" /><path d="M4.5 8v8M19.5 8v8M2 10v4M22 10v4" /></>);
export const GlobeIcon = icon(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z" /></>);
export const SpadeIcon = icon(<path d="M12 2.5C9 6.5 4 9 4 13a4 4 0 0 0 6.6 3L9.5 21h5l-1.1-5A4 4 0 0 0 20 13c0-4-5-6.5-8-10.5z" />, { filled: true });

/* Alerts */
export const AlertIcon = icon(<path d="M12 3.5L2.5 20h19zM12 10v4.5M12 17.5v.01" />);
export const InfoIcon = icon(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.5v.01" /></>);
export const BanIcon = icon(<><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></>);

/* Directions: "forward" points to the reading direction (right in English, left in Arabic). */
export const ArrowForwardIcon = icon(<path d="M4 12h16M14 6l6 6-6 6" />, { flipRtl: true });
export const ArrowBackIcon = icon(<path d="M20 12H4M10 6l-6 6 6 6" />, { flipRtl: true });
export const ChevronForwardIcon = icon(<path d="M9 5l7 7-7 7" />, { flipRtl: true });
export const ChevronBackIcon = icon(<path d="M15 5l-7 7 7 7" />, { flipRtl: true });
export const ChevronDownIcon = icon(<path d="M5 9l7 7 7-7" />);
export const ChevronUpIcon = icon(<path d="M5 15l7-7 7 7" />);

export const MODE_ICONS: Record<GameMode, (p: IconProps) => ReactNode> = {
  single_device: PhoneIcon,
  auto_director: MicIcon,
  player_host: CrownIcon,
  moderator: ClipboardIcon,
};

export const STATUS_ICONS: Record<StatusId, (p: IconProps) => ReactNode> = {
  lover: HeartIcon,
  protected: ShieldIcon,
  hypnotized: SpiralIcon,
  framed: MaskIcon,
  cursed: SkullIcon,
};
