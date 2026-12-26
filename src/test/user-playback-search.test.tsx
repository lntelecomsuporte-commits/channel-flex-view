import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { UserStatusBadgeView } from "@/components/admin/UserStatusBadgeView";

const stamp = (hour: number, minute = 0) => new Date(2026, 10, 26, hour, minute).toISOString();
const tunes = [
  { id: "a", session_id: "s", channel_name: "Canal 01", tuned_at: stamp(19) },
  { id: "b", session_id: "s", channel_name: "Canal 02", tuned_at: stamp(21) },
  { id: "c", session_id: "s", channel_name: "Dia seguinte", tuned_at: new Date(2026, 10, 27).toISOString() },
];
const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.splice(0).forEach(c => c.clear()); });

function setup(fail = false) {
  const requests: { table: string; filters: [string, string, string][] }[] = [];
  const client = { from(table: string) {
    const filters: [string, string, string][] = [];
    let paged = false;
    let offset = 0;
    const q: any = {};
    for (const method of ["select", "order", "limit"]) q[method] = () => q;
    for (const method of ["eq", "gte", "lte", "lt"]) q[method] = (col: string, value: string) => { filters.push([method, col, value]); return q; };
    q.range = (start: number) => { paged = true; offset = start; return q; };
    q.then = (resolve: any, reject: any) => {
      requests.push({ table, filters });
      const rows = table === "user_channel_history" ? tunes : [{ id: "s", started_at: stamp(14), last_heartbeat_at: stamp(23), ended_at: stamp(23), is_watching: false, current_channel_name: "Canal 02", user_channel_history: [{ id: "a" }] }];
      const data = rows.filter((r: any) => filters.every(([op, col, value]) => col === "user_id" || (op === "gte" ? r[col] >= value : op === "lte" ? r[col] <= value : op === "lt" ? r[col] < value : true)));
      return Promise.resolve({ data: paged ? data.slice(offset, offset + 500) : data, error: fail && table === "user_channel_history" ? new Error("missing table") : null }).then(resolve, reject);
    };
    return q;
  }};
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(qc);
  render(<QueryClientProvider client={qc}><UserStatusBadgeView userId="user" client={client} /></QueryClientProvider>);
  return requests;
}
async function open() {
  fireEvent.click(screen.getByRole("button", { name: "Offline" }));
  await screen.findByRole("button", { name: "Buscar Canal 01 em 26/11/2026 19:00" });
}

describe("editable playback search", () => {
  it("lists all tunes of a selected day, excluding the next day", async () => {
    const requests = setup(); await open();
    fireEvent.change(screen.getByLabelText("Data", { exact: true }), { target: { value: "2026-11-26" } });
    expect(screen.getByLabelText("± min")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Buscar reprodução" }));
    const results = within(screen.getByRole("region", { name: "Resultado da busca" }));
    await waitFor(() => expect(results.getByText("Canal 01")).toBeInTheDocument());
    expect(results.getByText("Canal 02")).toBeInTheDocument();
    expect(results.queryByText("Dia seguinte")).not.toBeInTheDocument();
    const filtered = requests.find(r => r.table === "user_channel_history" && r.filters.some(f => f[0] === "gte"));
    expect(filtered?.filters).toContainEqual(["lt", "tuned_at", new Date(2026, 10, 27).toISOString()]);
  });
  it("clicking a recent tune searches it and still allows changing the date/time and searching again", async () => {
    setup(); await open();
    fireEvent.click(screen.getByRole("button", { name: "Buscar Canal 01 em 26/11/2026 19:00" }));
    await waitFor(() => expect(screen.getAllByText("Sintonia", { exact: true })).toHaveLength(4));
    expect(screen.getByLabelText("Data", { exact: true })).toHaveValue("2026-11-26");
    expect(screen.getByLabelText("Horário (opcional)")).toHaveValue("19:00");
    fireEvent.change(screen.getByLabelText("Horário (opcional)"), { target: { value: "21:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar reprodução" }));
    await waitFor(() => expect(screen.getByText("Canal 02", { exact: true })).toBeInTheDocument());
    expect(screen.queryByText("Canal 01", { exact: true })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Data", { exact: true }), { target: { value: "2026-11-25" } });
    fireEvent.change(screen.getByLabelText("Horário (opcional)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar reprodução" }));
    await screen.findByText("Nenhuma sintonia em 25/11/2026.");
  });
  it("reports failed searches rather than claiming nothing played", async () => {
    setup(true);
    fireEvent.click(screen.getByRole("button", { name: "Offline" }));
    fireEvent.change(screen.getByLabelText("Data", { exact: true }), { target: { value: "2026-11-26" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar reprodução" }));
    await screen.findByText(/Não foi possível consultar o histórico/);
    expect(screen.queryByText("Nenhuma sintonia em 26/11/2026.")).not.toBeInTheDocument();
  });
});
