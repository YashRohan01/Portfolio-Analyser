import { useMutation, useQuery } from "@tanstack/react-query";
import { ApiError } from "../api/client";
import { Button, ErrorNote } from "../components/ui";
import { isApp, phone } from "./phone";

const useVersion = () =>
  useQuery({ queryKey: ["app version"], queryFn: () => phone.version(), enabled: isApp, staleTime: 10 * 60_000, refetchOnWindowFocus: true });

const useUpdate = () =>
  useMutation({
    mutationFn: () =>
      phone.installUpdate().catch((problem: Error) => {
        throw new ApiError(0, problem.message);
      }),
  });

/** Above every page of the app once there is a newer version. Most of the time it installs itself before anybody sees this. */
export function UpdateNotice() {
  const version = useVersion();
  const update = useUpdate();
  if (!version.data?.has_update) return null;
  return (
    <div className="update-notice" role="status">
      <div>
        <p>A new version of Kosh is ready.</p>
        <p className="hint">{update.isPending ? "Getting it. Kosh closes when it is installed, then open it again." : "You stay logged in."}</p>
        <ErrorNote error={update.error} />
      </div>
      <Button kind="primary" disabled={update.isPending} onClick={() => update.mutate()}>
        {update.isPending ? "Updating…" : "Update"}
      </Button>
    </div>
  );
}

/** A line in the settings. */
export function AppVersion() {
  const version = useVersion();
  if (!version.data) return null;
  return (
    <>
      <dt>App version</dt>
      <dd>
        {version.data.name}, {version.data.has_update ? "a newer one is ready" : "the newest"}
      </dd>
    </>
  );
}
