/** Leads from one transaction to a SIP and back. */
export function MakeSip({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <label className="check check-top">
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span>
        Make this a recurring SIP
        <span className="sub">
          {checked ? "Untick to add a single transaction instead" : "Opens the SIP form with what you have filled in"}
        </span>
      </span>
    </label>
  );
}
