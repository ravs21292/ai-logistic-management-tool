import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import * as adminApi from "@/api/adminApi";
import type { AdminKnowledgeSource } from "@/api/types";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";
import { responsiveDataTableMinCompact, responsiveDataTableShell } from "@/lib/uiClasses";

export function AdminKnowledgePage() {
  const PAGE_SIZE = 10;
  const [data, setData] = useState<{
    items: AdminKnowledgeSource[];
    page: number;
    totalPages: number;
    total: number;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [sourceKey, setSourceKey] = useState("");
  const [audience, setAudience] = useState<"shared" | "customer" | "carrier">("shared");
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [clearing, setClearing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listKnowledgeSources(page, PAGE_SIZE);
      setData(res);
    } catch (e) {
      setError(getAxiosErrorMessage(e, "Failed to load knowledge sources"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [page]);

  const onUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError("Please choose a PDF file.");
      return;
    }
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("file", file);
      if (title.trim()) form.append("title", title.trim());
      if (sourceKey.trim()) form.append("sourceKey", sourceKey.trim());
      form.append("audience", audience);
      form.append("replaceExisting", replaceExisting ? "true" : "false");
      const out = await adminApi.uploadKnowledgePdf(form);
      setNotice(
        `Updated "${out.sourceKey}": inserted ${out.insertedChunks}, reused ${out.reusedChunks}, removed ${out.removedChunks}.`
      );
      const shouldReloadCurrentPage = page === 1;
      setPage(1);
      setFile(null);
      setTitle("");
      setSourceKey("");
      setAudience("shared");
      setReplaceExisting(true);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (shouldReloadCurrentPage) {
        await load();
      }
    } catch (e) {
      setError(getAxiosErrorMessage(e, "Failed to upload PDF"));
    } finally {
      setUploading(false);
    }
  };

  const onDelete = async (key: string) => {
    try {
      const out = await adminApi.deleteKnowledgeSource(key);
      setNotice(`Deleted ${out.deleted} chunks from "${key}".`);
      const shouldReloadCurrentPage = page === 1;
      setPage(1);
      if (shouldReloadCurrentPage) {
        await load();
      }
    } catch (e) {
      setError(getAxiosErrorMessage(e, "Failed to delete source"));
    }
  };

  const confirmDelete = (key: string) => {
    toast.message("Delete this knowledge source?", {
      description: `This will remove "${key}" and its indexed chunks from the knowledge library.`,
      style: { borderColor: "#4338ca", background: "#eef2ff", color: "#0f172a" },
      action: {
        label: "Delete",
        onClick: () => {
          void onDelete(key);
        },
      },
      cancel: {
        label: "Cancel",
        onClick: () => {
          // cancelled by user
        },
      },
      duration: 8000,
    });
  };

  const clearLibrary = async (includeSeed: boolean) => {
    setClearing(true);
    setError(null);
    setNotice(null);
    try {
      const out = await adminApi.clearKnowledgeLibrary(includeSeed);
      setNotice(`${out.message} Deleted ${out.deleted} chunks.`);
      const shouldReloadCurrentPage = page === 1;
      setPage(1);
      if (shouldReloadCurrentPage) {
        await load();
      }
    } catch (e) {
      setError(getAxiosErrorMessage(e, "Failed to clear knowledge library"));
    } finally {
      setClearing(false);
    }
  };

  const confirmClearLibrary = (includeSeed: boolean) => {
    const title = includeSeed ? "Clear complete knowledge library?" : "Clear custom knowledge library?";
    const description = includeSeed
      ? "This will permanently delete all custom and seeded chunks. This action cannot be undone."
      : "This will permanently delete all custom uploaded chunks. Seeded FAQ remains available.";
    toast.message(title, {
      description,
      style: { borderColor: "#4338ca", background: "#eef2ff", color: "#0f172a" },
      action: {
        label: includeSeed ? "Delete all" : "Clear custom",
        onClick: () => {
          void clearLibrary(includeSeed);
        },
      },
      cancel: {
        label: "Cancel",
        onClick: () => {
          // cancelled by user
        },
      },
      duration: 10000,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Knowledge library</h1>
        <p className="text-slate-600">Upload policy documents, replace outdated content, and maintain active knowledge sources.</p>
      </div>

      <form onSubmit={onUpload} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Optional title"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            value={sourceKey}
            onChange={(e) => setSourceKey(e.target.value)}
            placeholder="Optional stable source key (e.g. policy-pricing-v1)"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={audience}
            onChange={(e) => setAudience(e.target.value as "shared" | "customer" | "carrier")}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="shared">Shared</option>
            <option value="customer">Customer</option>
            <option value="carrier">Carrier</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={replaceExisting} onChange={(e) => setReplaceExisting(e.target.checked)} />
          Replace existing source with same source key
        </label>
        <button
          type="submit"
          disabled={uploading}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {uploading ? "Uploading..." : "Upload and ingest PDF"}
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <button
          type="button"
          disabled={clearing}
          onClick={() => confirmClearLibrary(false)}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Clear custom library
        </button>
        <button
          type="button"
          disabled={clearing}
          onClick={() => confirmClearLibrary(true)}
          className="rounded-md border border-red-300 px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-60"
        >
          Clear all (including seeded)
        </button>
      </div>

      {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      {notice && <div className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</div>}

      <div className={responsiveDataTableShell}>
        <table className={responsiveDataTableMinCompact}>
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="px-4 py-3 font-medium text-slate-700">Source key</th>
              <th className="px-4 py-3 font-medium text-slate-700">Audience</th>
              <th className="px-4 py-3 font-medium text-slate-700">Chunks</th>
              <th className="px-4 py-3 font-medium text-slate-700">Updated</th>
              <th className="px-4 py-3 text-right font-medium text-slate-700">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">Loading...</td></tr>
            ) : (data?.items.length ?? 0) === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No custom knowledge sources yet.</td></tr>
            ) : (
              (data?.items ?? []).map((row) => (
                <tr key={row.sourceKey} className="border-b border-slate-100">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{row.sourceKey}</div>
                    <div className="text-xs text-slate-500">{row.title}</div>
                  </td>
                  <td className="px-4 py-3 capitalize text-slate-700">{row.audience}</td>
                  <td className="px-4 py-3 text-slate-700">{row.chunks}</td>
                  <td className="px-4 py-3 text-slate-600">{new Date(row.updatedAt).toLocaleString()}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => confirmDelete(row.sourceKey)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-red-600"
                      title="Delete source"
                      aria-label="Delete source"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                        <path d="M9 3h6l1 2h4v2H4V5h4l1-2zm1 6h2v9h-2V9zm4 0h2v9h-2V9zM6 9h2v9H6V9z" />
                      </svg>
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {data && data.total > PAGE_SIZE ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-sm text-slate-600">
            Page {data.page} of {data.totalPages}
          </span>
          <button
            type="button"
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-40"
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
