import { Link } from "react-router-dom";

function BellIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

export function NotificationBellLink({
  to,
  count,
  accentClass = "text-indigo-600",
}: {
  to: string;
  count: number;
  accentClass?: string;
}) {
  const label = count > 0 ? `${count} unread notifications` : "Notifications";

  return (
    <Link
      to={to}
      className={`relative inline-flex min-h-[2.75rem] min-w-[2.75rem] items-center justify-center rounded-lg p-2 ${accentClass} hover:bg-slate-100`}
      aria-label={label}
      title="Notifications"
    >
      <BellIcon className="h-5 w-5" />
      {count > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}
