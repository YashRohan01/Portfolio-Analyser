import { Menu as MenuIcon, Plus } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAccounts } from "../lib/accounts";
import { AccountForm } from "./AccountForm";
import { AddMoney } from "./AddMoney";
import { AddRecurring } from "./AddRecurring";
import { AddSip } from "./AddSip";
import { AddTransaction } from "./AddTransaction";
import type { NavItem } from "./Layout";
import { Button, Dialog, ErrorNote, Loading } from "./ui";

type Props = {
  /** The pages with a place of their own in the bar: two before the Add button and one after it. */
  items: NavItem[];
  /** The whole menu, for everything else. */
  menu: ReactNode;
};

/** The bar at the bottom of a phone, where a thumb reaches it. Wider screens have the menu at the side instead. */
export function PhoneBar({ items, menu }: Props) {
  const [open, setOpen] = useState<"add" | "menu" | null>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(null), [pathname]);
  const close = () => setOpen(null);
  const link = ({ to, label, short, icon: Icon, also }: NavItem) => (
    <NavLink key={to} to={to} end={to === "/"} className={also && pathname.startsWith(`${also}/`) ? "bar-item active" : "bar-item"}>
      <Icon size={20} aria-hidden />
      <span>{short ?? label}</span>
    </NavLink>
  );
  return (
    <>
      <nav className="phone-bar" aria-label="Quick">
        {items.slice(0, 2).map(link)}
        <button type="button" className="bar-item bar-add" aria-haspopup="dialog" onClick={() => setOpen("add")}>
          <Plus size={22} aria-hidden />
          <span>Add</span>
        </button>
        {items.slice(2).map(link)}
        <button type="button" className="bar-item" aria-haspopup="dialog" onClick={() => setOpen("menu")}>
          <MenuIcon size={20} aria-hidden />
          <span>More</span>
        </button>
      </nav>
      {open === "menu" && (
        <Dialog title="Menu" onClose={close}>
          <div className="phone-menu">{menu}</div>
        </Dialog>
      )}
      {open === "add" && <AddSheet onClose={close} />}
    </>
  );
}

/** Everything that can be added, from any page. It goes away together with the form that was opened from it. */
function AddSheet({ onClose }: { onClose: () => void }) {
  const accounts = useAccounts();
  const [addingAccount, setAddingAccount] = useState(false);
  const hasAccount = accounts.data?.some((item) => !item.closed_on);
  return (
    <Dialog title="Add" onClose={onClose}>
      <div className="add-sheet">
        <h3>Money</h3>
        <ErrorNote error={accounts.error} />
        {accounts.isPending && <Loading what="your accounts" />}
        {hasAccount && <AddMoney onDone={onClose} />}
        {hasAccount && <AddRecurring look="plain" onDone={onClose} />}
        {accounts.data && !hasAccount && (
          <>
            <p className="hint">Expenses and income need an account first: a bank account, card, wallet or cash.</p>
            <Button kind="primary" onClick={() => setAddingAccount(true)}>
              <Plus size={16} aria-hidden />
              Add account
            </Button>
          </>
        )}
        <h3>Investments</h3>
        <AddTransaction look="plain" label="Add purchase or sale" onDone={onClose} />
        <AddSip look="plain" onDone={onClose} />
      </div>
      {addingAccount && <AccountForm onClose={onClose} />}
    </Dialog>
  );
}
