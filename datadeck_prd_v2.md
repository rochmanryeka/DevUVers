# DataDeck AI-Executable PRD (Tauri 2.0)

## 1. System Identity

-   Product: DataDeck
-   Framework: Tauri 2.0
-   Frontend: React + TypeScript
-   Backend: Rust
-   Execution Agent: Claude Opus 4.6

## 2. Objective

Build a full desktop database client supporting: MySQL, PostgreSQL,
MongoDB, Redis, Elasticsearch

Features: - Multi-connection management - Query execution - Data
explorer - Visualization (charts) - Query history - Metrics

## 3. Constraints

-   Must use Tauri 2.0
-   Async operations only
-   IPC via Tauri commands

## 4. Project Structure

datadeck/ ├── src/ ├── src-tauri/

## 5. Database Interface

``` rust
pub trait DatabaseClient {
    async fn connect(&self) -> Result<(), String>;
    async fn disconnect(&self) -> Result<(), String>;
    async fn execute_query(&self, query: String) -> Result<QueryResult, String>;
    async fn list_databases(&self) -> Result<Vec<String>, String>;
    async fn list_tables(&self, db: String) -> Result<Vec<String>, String>;
    async fn get_schema(&self, table: String) -> Result<SchemaInfo, String>;
}
```

## 6. Modules

-   Connection Manager
-   Query Engine
-   Explorer
-   Visualization
-   History
-   Metrics

## 7. IPC Commands

-   run_query
-   create_connection
-   list_tables
-   get_schema

## 8. UI

Sidebar + Main Panel with tabs

## 9. Performance

-   Limit 100 rows
-   Async
-   Timeout 30s

## 10. Build

npm run tauri build Outputs: .app, .dmg

## 11. Testing

-   Rust unit test
-   Basic frontend test

## 12. Execution Order

1.  Setup
2.  DB Layer
3.  MySQL/Postgres
4.  Mongo
5.  Redis
6.  Elasticsearch
7.  IPC
8.  UI
9.  Charts
10. Metrics
11. Packaging

## 13. Output Expectation

-   Production-ready
-   No TODO
-   Fully runnable

------------------------------------------------------------------------

# 🤖 Claude Optimized Prompt

You are a senior Rust + React engineer.

Your task: Build a full production-ready desktop application using: -
Tauri 2.0 - Rust (backend) - React + TypeScript (frontend)

Requirements: - Follow the exact project structure - Implement ALL
modules (no skipping) - No placeholder or TODO - Code must compile and
run

Rules: - Generate code file-by-file - Each step must be complete before
moving on - Use best practices (clean architecture, async, error
handling)

Output format: - Show file path - Then full file content

Do NOT: - Skip steps - Assume missing parts - Leave incomplete
implementations

------------------------------------------------------------------------

# 🧭 Multi-Step Execution Plan

## Phase 1: Project Setup

-   Initialize Tauri 2.0 + React TS
-   Setup folder structure
-   Configure build

## Phase 2: Core Backend

-   Implement DatabaseClient trait
-   Setup Rust modules
-   Add async runtime (Tokio)

## Phase 3: Database Implementations

-   MySQL + PostgreSQL
-   MongoDB
-   Redis
-   Elasticsearch

## Phase 4: IPC Layer

-   Implement all Tauri commands
-   Connect frontend ↔ backend

## Phase 5: Frontend Foundation

-   Setup layout (sidebar + tabs)
-   Create connection UI
-   Setup state management (Zustand)

## Phase 6: Query System

-   Build query editor
-   Connect to IPC
-   Render results

## Phase 7: Explorer

-   Tree navigation
-   Schema viewer

## Phase 8: Visualization

-   Integrate chart library
-   Transform data → chart

## Phase 9: Metrics & History

-   Query history
-   Execution metrics

## Phase 10: Polish & Packaging

-   Error handling
-   Performance optimization
-   Build .app and .dmg

------------------------------------------------------------------------

# 🚀 Execution Rule

Claude MUST: - Complete each phase fully before next - Validate code
compiles - Ensure no runtime errors
