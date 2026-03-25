import React, { useState } from 'react';
import { useAppStore } from '../store';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';

import type { PieLabelRenderProps } from 'recharts';

const COLORS = ['#89b4fa', '#a6e3a1', '#f9e2af', '#f38ba8', '#cba6f7', '#74c7ec', '#fab387', '#94e2d5'];

type ChartType = 'bar' | 'line' | 'pie';

export const Visualization: React.FC = () => {
  const { queryResult } = useAppStore();
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [xColumn, setXColumn] = useState<string>('');
  const [yColumn, setYColumn] = useState<string>('');

  if (!queryResult || queryResult.columns.length === 0) {
    return (
      <div className="empty-state">
        <div className="icon">📊</div>
        <div className="message">Run a query first to visualize the data</div>
      </div>
    );
  }

  const columns = queryResult.columns;
  const effectiveX = xColumn || columns[0] || '';
  const effectiveY = yColumn || (columns.length > 1 ? columns[1] : columns[0]) || '';
  const xIndex = columns.indexOf(effectiveX);
  const yIndex = columns.indexOf(effectiveY);

  const chartData = queryResult.rows.map((row) => {
    const xVal = row[xIndex];
    const yVal = row[yIndex];
    return {
      name: xVal !== null && xVal !== undefined ? String(xVal) : 'null',
      value: typeof yVal === 'number' ? yVal : Number(yVal) || 0,
    };
  });

  return (
    <div className="chart-panel">
      <div className="chart-controls">
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label>Chart Type</label>
          <select value={chartType} onChange={(e) => setChartType(e.target.value as ChartType)}>
            <option value="bar">Bar Chart</option>
            <option value="line">Line Chart</option>
            <option value="pie">Pie Chart</option>
          </select>
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label>X Axis</label>
          <select value={effectiveX} onChange={(e) => setXColumn(e.target.value)}>
            {columns.map((col) => (
              <option key={col} value={col}>{col}</option>
            ))}
          </select>
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label>Y Axis</label>
          <select value={effectiveY} onChange={(e) => setYColumn(e.target.value)}>
            {columns.map((col) => (
              <option key={col} value={col}>{col}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="chart-container">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === 'bar' ? (
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#313244" />
              <XAxis dataKey="name" stroke="#6c7086" fontSize={11} />
              <YAxis stroke="#6c7086" fontSize={11} />
              <Tooltip
                contentStyle={{
                  background: '#1e1e2e',
                  border: '1px solid #313244',
                  borderRadius: 6,
                  color: '#cdd6f4',
                  fontSize: 12,
                }}
              />
              <Legend />
              <Bar dataKey="value" fill="#89b4fa" radius={[4, 4, 0, 0]} />
            </BarChart>
          ) : chartType === 'line' ? (
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#313244" />
              <XAxis dataKey="name" stroke="#6c7086" fontSize={11} />
              <YAxis stroke="#6c7086" fontSize={11} />
              <Tooltip
                contentStyle={{
                  background: '#1e1e2e',
                  border: '1px solid #313244',
                  borderRadius: 6,
                  color: '#cdd6f4',
                  fontSize: 12,
                }}
              />
              <Legend />
              <Line type="monotone" dataKey="value" stroke="#89b4fa" strokeWidth={2} dot={{ fill: '#89b4fa' }} />
            </LineChart>
          ) : (
            <PieChart>
              <Pie
                data={chartData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                outerRadius={120}
                label={(props: PieLabelRenderProps) => `${String(props.name ?? '')} ${(Number(props.percent ?? 0) * 100).toFixed(0)}%`}
              >
                {chartData.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  background: '#1e1e2e',
                  border: '1px solid #313244',
                  borderRadius: 6,
                  color: '#cdd6f4',
                  fontSize: 12,
                }}
              />
              <Legend />
            </PieChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
};
