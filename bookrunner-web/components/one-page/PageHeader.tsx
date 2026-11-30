import { APP_NAME } from "@/lib/brand";

interface Props {
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
}

// No navigation: the brand on the left, who's signed in and Sign out on the right.
export function PageHeader({ name, email, avatarUrl }: Props) {
  const label = name ?? email ?? "You";
  return (
    <header className="op-header">
      <span className="op-brand">{APP_NAME}</span>
      <div className="op-user">
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="op-avatar" src={avatarUrl} alt="" width={28} height={28} referrerPolicy="no-referrer" />
        ) : (
          <span className="op-avatar op-avatar-initial" aria-hidden="true">{label.charAt(0).toUpperCase()}</span>
        )}
        <span className="op-user-name">{label}</span>
        <form action="/auth/sign-out" method="post">
          <button type="submit" className="op-btn op-btn-quiet op-btn-small">Sign out</button>
        </form>
      </div>
    </header>
  );
}
