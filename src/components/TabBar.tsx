import React from 'react';
import { useAppStore } from '../store';
import { X, Plus } from 'lucide-react';

export const TabBar: React.FC = () => {
  const { tabs, activeTabId, setActiveTab, removeTab, addTab } = useAppStore();

  return (
    <div className="tab-bar">
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={`tab ${activeTabId === tab.id ? 'active' : ''}`}
          onClick={() => setActiveTab(tab.id)}
        >
          <span className={`tab-type-dot ${tab.type}`} />
          <span>{tab.title}</span>
          {tabs.length > 1 && (
            <button
              className="close-tab"
              onClick={(e) => {
                e.stopPropagation();
                removeTab(tab.id);
              }}
            >
              <X size={12} />
            </button>
          )}
        </div>
      ))}
      <button className="tab-add" onClick={() => addTab('query', 'Query')}>
        <Plus size={14} />
      </button>
    </div>
  );
};
