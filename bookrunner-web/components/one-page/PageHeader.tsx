import { APP_NAME } from "@/lib/brand";
import { DeleteMyData } from "./AccountMenu";

interface Props {
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
  // The server action behind Katie's "Delete my data". Left out, the menu has no delete item.
  deleteMyData?: () => Promise<void>;
}

// No navigation: the brand on the left, and the account menu (who's signed in, Sign out, Delete my
// data) on the right. <details> opens it without any script.
export function PageHeader({ name, email, avatarUrl, deleteMyData }: Props) {
  const label = name ?? email ?? "You";
  return (
    <header className="op-header">
      <span className="op-brand">{APP_NAME}</span>
      <details className="op-account">
        <summary className="op-user">
          {avatarUrl ? (
            <img className="op-avatar" src={avatarUrl} alt="" width={28} height={28} referrerPolicy="no-referrer" />
          ) : (
            <span className="op-avatar op-avatar-initial" aria-hidden="true">{label.charAt(0).toUpperCase()}</span>
          )}
          <span className="op-user-name">{label}</span>
          <span className="op-sr-only">Account menu</span>
        </summary>
        <div className="op-account-menu" role="group" aria-label="Account">
          {email ? <p className="op-small op-muted op-account-email">{email}</p> : null}
          <form action="/auth/sign-out" method="post">
            <button type="submit" className="op-btn op-btn-quiet op-btn-small">Sign out</button>
          </form>
          {deleteMyData ? (
            <div className="op-account-danger">
              <DeleteMyData deleteMyData={deleteMyData} />
            </div>
          ) : null}
        </div>
      </details>
    </header>
  );
}
