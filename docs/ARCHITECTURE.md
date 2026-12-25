# Архитектура инфраструктуры ISAD Hub

## Среда развёртывания

- Хост: MacBook с Apple Silicon.
- Виртуализация: UTM.
- Гостевая ОС: Ubuntu Server.
- Ресурсы ВМ: 4 ГБ RAM, диск 30 ГБ.
- Контейнеризация: Docker Compose.
- Внешний доступ: ngrok и локальная серверная инфраструктура.

## Схема компонентов

```mermaid
flowchart TD
    U[Пользователь] --> N[ngrok]
    N --> A[App: React и Node.js]
    A --> D[(PostgreSQL)]
    A --> S[Assistant service]
    S --> D
    S --> Q[Yandex Cloud Qwen]
    S --> E[Yandex Embeddings]
    T[systemd timers] --> M[Monitoring]
    T --> B[Encrypted backup]
    M --> A
    M --> S
    M --> D
    D --> B
    F[Учебные файлы] --> B
    B --> R[Зашифрованные копии]
    R --> O[Ручной экспорт на MacBook]
```

## Сервисы

| Сервис | Назначение | Порт |
|---|---|---|
| app | Frontend React/Vite | 5173 |
| app | Backend Node.js | 3000 |
| assistant | RAG и генерация ответов | 3001, внутри Docker |
| db | PostgreSQL 16 | 5432, на ВМ 5433 |

Frontend, backend и PostgreSQL опубликованы на loopback-интерфейсе ВМ.
Внешний доступ организуется отдельно.

## Хранение данных

- isad — база учебного портала.
- isad_assistant — база помощника и RAG.
- pgdata — постоянный Docker volume PostgreSQL.
- work/uploads — загруженные учебные материалы.
- .env — локальная конфигурация и секреты, вне Git.

## Интеграция LLM

Qwen4-35B-A3B используется через облачный API.
Гибридный поиск объединяет лексический поиск и эмбеддинги.
Ответ формируется по найденным учебным материалам.

При ошибке генерации предусмотрен резервный режим
поиска с отображением источников.

Подробности ML-архитектуры: [ML-REPORT](ML-REPORT.md).
