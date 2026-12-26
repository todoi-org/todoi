// What a route shows when it throws instead of the router's generic exception screen (DESIGN.md › States).
// Inside the app frame the shell stays usable and the page offers Retry and the Inbox; a session that could
// not be opened (the guest workspace is created on first visit) explains that and offers Try again and
// Log in. The underlying reason follows in a quieter line.
import { useNavigate, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { SessionStartError } from "../auth";
import { useEffect } from "react";

import { ApiError, errorMessage } from "../data/api";
import { reportError } from "../errorReporting";
import { isStaleBuildError, reloadForNewBuild } from "../staleBuild";
import { useOnline } from "../design/core/ConnectionStatus";
import { EmptyState } from "../design/core/EmptyState";
import "./screens.css";

function ErrorState({ title, hint, error, reset, secondary, page, retryLabel = "Try again", retryIcon = "refresh-cw", onRetry, detail = true }: { title: string; hint: string; error: unknown; reset: () => void; secondary: { label: string; onClick: () => void }; page?: boolean; retryLabel?: string; retryIcon?: "refresh-cw" | "inbox"; onRetry?: () => void; /** The reason in a quieter line @default true */ detail?: boolean }) {
  const router = useRouter();
  const retry =
    onRetry ??
    (() => {
      reset();
      void router.invalidate();
    });
  return (
    <div className="td-screen-canvas" style={page ? { minHeight: "100dvh", display: "grid" } : undefined}>
      <EmptyState tone="danger" icon="circle-alert" title={title} hint={hint} action={{ label: retryLabel, icon: retryIcon, onClick: retry }} secondary={secondary}>
        {detail ? <p className="td-empty-hint td-route-error-detail">{errorMessage(error)}</p> : null}
      </EmptyState>
    </div>
  );
}

/** A screen failed to load or render: inside the app frame, or as a whole page (`page`). */
export function ScreenError({ error, reset, page }: ErrorComponentProps & { page?: boolean }) {
  const navigate = useNavigate();
  const stale = isStaleBuildError(error);
  const online = useOnline();
  // Reported once per problem (errorReporting.ts); an API refusal is the server's to record, not a crash. A part of
  // the build from before a deploy is no fault: the tab reloads to the new build (once; staleBuild.ts). Offline the
  // part couldn't arrive at all: the tab waits, and reloads when the connection is back.
  useEffect(() => {
    if (stale) {
      if (online) reloadForNewBuild();
    } else if (!(error instanceof ApiError)) reportError(error, "Screen failed");
  }, [error, stale, online]);
  if (stale && !online)
    return (
      <ErrorState
        page={page}
        title="You're offline"
        hint="This screen needs a connection the first time it opens. It opens by itself once you're back online; nothing you saved is lost."
        error={error}
        reset={reset}
        // No Reload here: offline it would swap the app for the browser's offline page.
        retryLabel="Go to Inbox"
        retryIcon="inbox"
        detail={false}
        onRetry={() => void navigate({ to: "/inbox", search: {} })}
        secondary={{ label: "Back", onClick: () => history.back() }}
      />
    );
  if (stale)
    return (
      <ErrorState
        page={page}
        title="Todoi was updated"
        hint="This tab still runs the version from before. Reload to get the new one; nothing you saved is lost."
        error={error}
        reset={reset}
        retryLabel="Reload"
        detail={false}
        onRetry={() => location.reload()}
        secondary={{ label: "Go to Inbox", onClick: () => void navigate({ to: "/inbox", search: {} }) }}
      />
    );
  return (
    <ErrorState
      page={page}
      title="This page couldn't be shown"
      hint="Something failed while loading it. Try again, or go to your Inbox."
      error={error}
      reset={reset}
      secondary={{ label: "Go to Inbox", onClick: () => void navigate({ to: "/inbox", search: {} }) }}
    />
  );
}

/** The app frame's own start: the browser session (a guest workspace on first visit) could not be opened. */
export function SessionError(props: ErrorComponentProps) {
  const { error, reset } = props;
  const navigate = useNavigate();
  // Anything else that reaches here (the frame itself failed to render) is a page error, not a sign-in problem.
  if (!(error instanceof SessionStartError)) return <ScreenError {...props} page />;
  return (
    <ErrorState
      page
      title="Couldn't open your workspace"
      hint={navigator.onLine ? "Todoi didn't answer. Try again in a moment, or log in to an account." : "You're offline. Connect and try again."}
      error={error}
      reset={reset}
      secondary={{ label: "Log in", onClick: () => void navigate({ to: "/login" }) }}
    />
  );
}
