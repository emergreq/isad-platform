# Эксплуатация и мониторинг

## Мониторинг

Скрипт scripts/monitor.sh проверяет:

- состояние контейнеров app, assistant и db;
- HTTP-ответы frontend и backend;
- использование диска;
- доступную оперативную память;
- свежесть завершённой резервной копии.

| Проверка | Порог |
|---|---|
| Диск | 85% использования |
| RAM | Менее 15% доступной памяти |
| Бэкап | Старше 30 часов или отсутствует |
| Frontend | Ответ отличается от 200 |
| Backend без авторизации | Ответ отличается от 401 |

Свежесть копии определяется по времени маркера COMPLETE.
Проверка целостности выполняется отдельно.

## Установка мониторинга

```bash
sudo install -o root -g root -m 755 \
    scripts/monitor.sh /usr/local/sbin/isad-monitor

sudo install -m 644 deploy/systemd/isad-monitor.service \
    /etc/systemd/system/

sudo install -m 644 deploy/systemd/isad-monitor.timer \
    /etc/systemd/system/

sudo systemctl daemon-reload
sudo systemctl enable --now isad-monitor.timer
```

Период проверки составляет примерно одну минуту.

## Диагностика

```bash
sudo docker compose ps -a
sudo docker stats --no-stream
systemctl --failed
systemctl list-timers --all | grep isad
sudo journalctl -u isad-monitor.service -n 30 --no-pager
```

## Логирование

Docker использует json-file с ротацией:
максимум 10 МБ на файл, до трёх файлов на контейнер.

## Телеметрия LLM

```bash
sudo docker compose logs -f --tail=0 app assistant \
    | grep --line-buffered -E '"stage":"(model_call|rag_result)"'
```

Основные поля:

- request_id — идентификатор операции;
- elapsed_ms — длительность;
- prompt_tokens и completion_tokens — расход токенов;
- finish_reason — причина завершения генерации;
- status и error_code — результат вызова;
- fallback и retrieval_fallback — резервные режимы;
- sources_count — число найденных источников.

Содержимое вопросов, ответов и ключи API не должны
выводиться в телеметрию.

## Восстановление помощника при сбое

```bash
sudo docker compose up -d --no-deps \
    --wait --wait-timeout 90 assistant

sudo systemctl start isad-monitor.service
```

Мониторинг фиксирует ошибки в journald. Внешние уведомления
и автоматическое устранение отказов пока не реализованы.
