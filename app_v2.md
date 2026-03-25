PRD: DevUVers – All-in-One Developer Workspace
Version: 1.0

Status: Draft for AI Implementation

Model Focus: Claude 4.6 Opus

1. Executive Summary
DevUVers adalah aplikasi desktop berbasis Tauri yang mengeliminasi context switching bagi developer dengan menggabungkan API Client, Database Explorer, Container Management, dan Dev-Utils.

2. Functional Requirements
2.1 API Client (Postman-like)

• REST (cURL support) & gRPC.

• Environment variables & History.

2.2 Database Explorer

• MySQL, PostgreSQL, Redis, MongoDB, Elasticsearch.

• SQL Editor dengan autocomplete & Visual Data Grid.

2.3 Container Management

• Docker & Podman monitoring.

• Real-time logs & Network/Volume visualizer.

2.4 Dev-Utils

• Base64, JWT Debugger, JSON Formatter, String-to-Byte.

3. Technical Stack
• Frontend: Next.js 15+ (App Router).

• Desktop Wrapper: Tauri (Rust backend untuk akses sistem).

• State: Zustand.

• Styling: Tailwind CSS + Shadcn UI.
