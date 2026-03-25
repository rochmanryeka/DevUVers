import React from 'react';

interface DataTableProps {
  columns: string[];
  rows: (string | number | boolean | null)[][];
}

export const DataTable: React.FC<DataTableProps> = ({ columns, rows }) => {
  if (columns.length === 0) return null;

  return (
    <div className="data-table-wrapper">
      <table className="data-table">
        <thead>
          <tr>
            <th style={{ width: 50, color: 'var(--text-muted)' }}>#</th>
            {columns.map((col, i) => (
              <th key={i}>{col}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIdx) => (
            <tr key={rowIdx}>
              <td style={{ color: 'var(--text-muted)' }}>{rowIdx + 1}</td>
              {row.map((cell, cellIdx) => (
                <td key={cellIdx}>
                  {cell === null || cell === undefined ? (
                    <span className="null-value">NULL</span>
                  ) : typeof cell === 'object' ? (
                    JSON.stringify(cell)
                  ) : (
                    String(cell)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
