import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, FilePlus2, Search } from 'lucide-react';
import { Employee } from '../types/iou';
import { EMPLOYEES, normalizeDepartment } from '../utils/iouStorage';

interface DirectoryViewProps {
  onSelectEmployeeForIOU: (emp: Employee) => void;
}

const PAGE_SIZE = 50;

export const DirectoryView: React.FC<DirectoryViewProps> = ({ onSelectEmployeeForIOU }) => {
  const [query, setQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [page, setPage] = useState(1);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const e of EMPLOYEES) {
      set.add(normalizeDepartment(e.department));
    }
    return ['ALL', ...Array.from(set).sort()];
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EMPLOYEES.filter((e) => {
      if (selectedDept !== 'ALL' && normalizeDepartment(e.department) !== selectedDept) {
        return false;
      }
      if (!q) return true;
      return (
        String(e.sl).includes(q) ||
        e.id.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        normalizeDepartment(e.department).toLowerCase().includes(q)
      );
    });
  }, [query, selectedDept]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="no-print max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Active Employee Directory</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {EMPLOYEES.length.toLocaleString()} active personnel synced from Update Active List (26-Nov-2026)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search ID, name, designation..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <select
            aria-label="Filter by department"
            value={selectedDept}
            onChange={(e) => {
              setSelectedDept(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
          >
            {departments.map((dept) => (
              <option key={dept} value={dept}>
                {dept === 'ALL' ? 'All Departments' : dept}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4 w-16">SL</th>
                <th className="py-2.5 px-4 w-32">ID No.</th>
                <th className="py-2.5 px-4">Employee Name</th>
                <th className="py-2.5 px-4">Department / Section</th>
                <th className="py-2.5 px-4">Designation / Position</th>
                <th className="py-2.5 px-4 text-right w-32">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No employees matched &ldquo;{query}&rdquo;.
                  </td>
                </tr>
              ) : (
                pageItems.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2 px-4 font-mono-num text-slate-500">{emp.sl}</td>
                    <td className="py-2 px-4 font-mono-num font-semibold text-slate-900">
                      {emp.id}
                    </td>
                    <td className="py-2 px-4 font-medium text-slate-900">{emp.name}</td>
                    <td className="py-2 px-4 text-slate-700">
                      {normalizeDepartment(emp.department)}
                    </td>
                    <td className="py-2 px-4 text-slate-700">{emp.designation}</td>
                    <td className="py-2 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectEmployeeForIOU(emp)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-900 bg-slate-100 hover:bg-slate-900 hover:text-white rounded transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                        Issue IOU
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <div className="font-mono-num">
            Showing {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length.toLocaleString()}{' '}
            employees
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <span className="font-mono-num px-2">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
