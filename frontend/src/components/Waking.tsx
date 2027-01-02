import { useWaking } from "../lib/waking";

/** Over every page while the server starts. What was asked for comes by itself, so there is nothing to press. */
export function Waking() {
  const isWaking = useWaking();
  return (
    <div className="waking" role="status">
      {isWaking && <p>Kosh is waking up. This can take a minute.</p>}
    </div>
  );
}
