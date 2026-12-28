import { Page } from "./Layout";
import { Button } from "./ui";

/** In place of a page whose file can't be loaded, for example because the connection was lost. */
export function NotLoaded() {
  return (
    <Page title="This page can't open yet" lead="Its file couldn't be loaded. Check your internet connection.">
      <div>
        <Button kind="primary" onClick={() => location.reload()}>
          Try again
        </Button>
      </div>
    </Page>
  );
}
