import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../api/client";
import { AuthProvider } from "./AuthContext";
import { UserPages } from "./UserPages";

const refreshSession = vi.hoisted(() => vi.fn());
vi.mock("../api/client", async (original) => ({ ...(await original<typeof import("../api/client")>()), refreshSession }));

test("a server that can't be reached is said in words, not with a login page", async () => {
  refreshSession.mockRejectedValueOnce(new ApiError(0, "Can't reach the server.")).mockResolvedValueOnce(false);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <UserPages>
          <p>The app</p>
        </UserPages>
      </AuthProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Can't reach the server.")).toBeInTheDocument();
  expect(screen.queryByText("The app")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("The app")).toBeInTheDocument();
});
