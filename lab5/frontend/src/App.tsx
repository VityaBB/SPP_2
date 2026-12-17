import { useState } from 'react';
import { useQuery } from '@apollo/client';
import { STATS_QUERY } from './graphql';
import { formatNumber } from './format';
import { CatalogTab } from './components/CatalogTab';
import { QueryBuilderTab } from './components/QueryBuilderTab';
import { SystemTab } from './components/SystemTab';
import type { StatsData } from './types';

type TabKey = 'catalog' | 'builder' | 'system';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('catalog');
  const { data, refetch } = useQuery<StatsData>(STATS_QUERY, {
    pollInterval: 15000,
    notifyOnNetworkStatusChange: true,
  });
  const stats = data?.stats;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <div className="brand-mark">BV</div>
            <div>
              <h1>BookVerse</h1>
              <p>GraphQL-агрегатор книг · лабораторная работа №5</p>
            </div>
          </div>

          <nav className="tabs" aria-label="Разделы приложения">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'catalog' ? 'active' : ''}`}
              onClick={() => setActiveTab('catalog')}
            >
              Каталог
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'builder' ? 'active' : ''}`}
              onClick={() => setActiveTab('builder')}
            >
              Конструктор запроса
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'system' ? 'active' : ''}`}
              onClick={() => setActiveTab('system')}
            >
              Система
            </button>
          </nav>
        </div>

        {stats && (
          <div className="stats-bar">
            <div className="stat-pill">
              <span>Книг</span>
              <strong>{formatNumber(stats.totalBooks)}</strong>
            </div>
            <div className="stat-pill">
              <span>Источников</span>
              <strong>{stats.bySource.length}</strong>
            </div>
            <div className="stat-pill">
              <span>Авторов</span>
              <strong>{formatNumber(stats.totalAuthors)}</strong>
            </div>
            <div className="stat-pill">
              <span>Категорий</span>
              <strong>{formatNumber(stats.totalCategories)}</strong>
            </div>
            <div className="stat-pill">
              <span>Отзывов</span>
              <strong>{formatNumber(stats.totalReviews)}</strong>
            </div>
            <div className="stat-pill sources-pill">
              <span>Данные из</span>
              <strong>
                {stats.bySource
                  .map((item) => `${item.value.toLowerCase()} ${formatNumber(item.count)}`)
                  .join(' · ')}
              </strong>
            </div>
          </div>
        )}
      </header>

      <main className="app-main">
        {activeTab === 'catalog' && (
          <CatalogTab onStatsChanged={() => void refetch()} />
        )}
        {activeTab === 'builder' && <QueryBuilderTab />}
        {activeTab === 'system' && <SystemTab />}
      </main>

      <footer className="app-footer">
        <span>BookVerse · клиент-серверное приложение на GraphQL (Apollo Server + Apollo Client)</span>
        <span>Данные: Project Gutenberg (Gutendex), Open Library, Crossref</span>
      </footer>
    </div>
  );
}
