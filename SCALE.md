# Scale Plan: 10,000 RPS Blueprint

This service currently achieves multi-instance safety and atomic concurrency resolution by pushing transactional locks down to the database engine (utilizing SQLite's WAL mode and synchronous constraints). However, scaling to 10,000 Requests Per Second (RPS) requires transitioning from a local, disk-bound architecture to a distributed, highly available system.

Here is the blueprint for migrating this logic to a production environment.

## 1. The Cache & Rate Limiting Tier
* **Current State:** Rate limits are enforced via a single SQL `UPDATE` statement with a `WHERE count < limit` boundary. While perfectly safe for concurrency, hitting a relational DB for every token check at 10k RPS is a massive I/O bottleneck.
* **Production Upgrade:** Offload rate limiting entirely to a **Redis Cluster**. We will use a Sliding Window or Token Bucket algorithm executed via **Lua scripts**. Lua ensures the token check and consumption occur as a single, atomic operation within Redis, completely bypassing the primary database.

## 2. Distributed Idempotency 
* **Current State:** DB-level `ON CONFLICT` atomic upsert on the primary table.
* **Production Upgrade:** Store short-lived idempotency keys in **Redis (using `SETNX` for atomic locks)**. If the `SETNX` operation succeeds, the worker processes the request. If it fails, the worker knows another instance is handling it and can return a `409 Conflict`. Only permanent, successful records are written to the main database.

## 3. Database Layer (PostgreSQL)
* SQLite must be replaced with **PostgreSQL** to handle concurrent write streams from multiple horizontal application instances.
* **Connection Pooling:** At 10k RPS, horizontally scaled Node.js instances will quickly exhaust PostgreSQL's max connections. We must deploy **PgBouncer** in transaction-pooling mode directly in front of the database to multiplex thousands of lightweight client connections into a small, highly efficient pool of real database connections.
* **Indexing:** A B-Tree index on `(user_id, created_at)` is required to ensure the `GET /v1/signals` endpoint remains performant at scale.

## 4. Ingress & Application Layer
* **Horizontal Scaling:** Deploy the Node.js/Fastify service across multiple instances using Kubernetes (HPA) or AWS ECS. 
* **Event Loop Optimization:** Node.js apps can be CPU-bound under heavy I/O serialization. Run Fastify instances using `pm2` cluster mode to spawn a worker process for every physical CPU core, maximizing throughput. Terminate SSL/TLS at the Load Balancer (AWS ALB / NGINX) to offload cryptographic overhead.

## 5. Asynchronous Queuing (Optional Decoupling)
If immediate read-after-write consistency is not strictly required for the `GET /v1/signals` endpoint immediately after a `POST`, we can decouple ingestion from storage entirely:
1. Fastify endpoint performs Idempotency and Rate Limit checks via Redis.
2. Service publishes the payload to an **Apache Kafka** topic or **RabbitMQ** exchange.
3. Endpoint instantly returns `202 Accepted` to the client.
4. Background worker nodes consume the queue and batch-insert into PostgreSQL at a safe, controlled velocity, shielding the primary database from massive traffic spikes.