import { beforeEach, describe, expect, it, vi } from "vitest";
import { CoaRepository } from "../../src/modules/coa/coa.repository";
import { coaTemplateFor } from "../../src/modules/coa/coa.template";

describe("CoaRepository sync", () => {
  const syncedAccounts = () => coaTemplateFor("LEMBAGA").map(({ scope: _scope, ...account }) => ({
    ...account,
    id: `id-${account.code}`,
    isSystem: true,
    isEditable: false,
    isDeletable: false,
    isActive: true,
  }));
  const tx = {
    accountingBook: { upsert: vi.fn() },
    chartOfAccount: { findMany: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
  };
  const prisma = { $transaction: (run: (client: typeof tx) => Promise<void>) => run(tx) };
  const repository = new CoaRepository(prisma as never);

  beforeEach(() => {
    vi.resetAllMocks();
    tx.accountingBook.upsert.mockResolvedValue({ id: "book-1" });
  });

  it("writes no accounts when they already match the template", async () => {
    tx.chartOfAccount.findMany.mockResolvedValue(syncedAccounts());
    await repository.syncCoaForLembaga("lembaga-1");
    expect(tx.chartOfAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.chartOfAccount.upsert).not.toHaveBeenCalled();
  });

  it("creates every template account for an empty book", async () => {
    tx.chartOfAccount.findMany.mockResolvedValue([]);
    await repository.syncCoaForLembaga("lembaga-1");
    expect(tx.chartOfAccount.upsert).toHaveBeenCalledTimes(coaTemplateFor("LEMBAGA").length);
  });

  it("writes only changed or inactive accounts", async () => {
    const accounts = syncedAccounts();
    accounts[0].name = "Nama lama";
    accounts[1].isActive = false;
    tx.chartOfAccount.findMany.mockResolvedValue(accounts);
    await repository.syncCoaForLembaga("lembaga-1");
    const codes = tx.chartOfAccount.upsert.mock.calls.map(([args]) => args.create.code);
    expect(codes).toEqual([accounts[0].code, accounts[1].code]);
  });

  it("deactivates only active system accounts missing from the template", async () => {
    const [base] = syncedAccounts();
    tx.chartOfAccount.findMany.mockResolvedValue([
      ...syncedAccounts(),
      { ...base, id: "obsolete", code: "99991" },
      { ...base, id: "already-inactive", code: "99992", isActive: false },
      { ...base, id: "custom", code: "99993", isSystem: false },
    ]);
    await repository.syncCoaForLembaga("lembaga-1");
    expect(tx.chartOfAccount.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ["obsolete"] } },
      data: { isActive: false },
    });
    expect(tx.chartOfAccount.upsert).not.toHaveBeenCalled();
  });
});
