# TaskBridge --- Freelance Task Marketplace

TaskBridge is a freelance task marketplace designed to connect clients
who need work completed with freelancers who can deliver it. The
platform supports the core marketplace workflow: users register and
authenticate, clients publish tasks, freelancers discover tasks and
submit bids, and clients accept bids to assign work. The backend
separates user management, task management, and payment processing into
independently responsible services.

The project is also a practical exploration of distributed backend
development and deployment. It uses a service-oriented architecture,
asynchronous communication through Redis, API gateway routing,
containerization, Kubernetes experimentation, and a Jenkins
continuous-integration pipeline.

> **Project status:** The core User, Task, and Payment services form the
> main implemented workflow. The Notification Service is represented by
> a placeholder container in the supplied Docker Compose configuration
> and should not be treated as a completed production service. Review
> any in-progress features and deployment configuration before
> presenting them as production-ready.

------------------------------------------------------------------------

## Contents

-   [Overview](#overview)
-   [Core workflow](#core-workflow)
-   [Architecture](#architecture)
-   [Services and responsibilities](#services-and-responsibilities)
-   [Technology stack](#technology-stack)
-   [Inter-service communication](#inter-service-communication)
-   [Authentication and security](#authentication-and-security)
-   [Payment and escrow workflow](#payment-and-escrow-workflow)
-   [Repository structure](#repository-structure)
-   [Prerequisites](#prerequisites)
-   [Local setup](#local-setup)
-   [Environment configuration](#environment-configuration)
-   [Running the application](#running-the-application)
-   [Useful Make commands](#useful-make-commands)
-   [Database setup and persistence](#database-setup-and-persistence)
-   [Kubernetes experimentation](#kubernetes-experimentation)
-   [Continuous integration](#continuous-integration)
-   [Deployment overview](#deployment-overview)
-   [Troubleshooting](#troubleshooting)
-   [Security considerations](#security-considerations)
-   [Future improvements](#future-improvements)

------------------------------------------------------------------------

## Overview

TaskBridge is built around a marketplace workflow:

1.  A user registers and signs in.
2.  A client creates and publishes a task.
3.  Freelancers browse available tasks and submit bids.
4.  The client reviews bids and accepts one.
5.  The Task Service assigns the task to the selected freelancer and
    publishes a `BID_ACCEPTED` event.
6.  The Payment Service consumes that event and creates a pending escrow
    transaction.
7.  The payment workflow is initiated and payment callbacks are verified
    before the transaction moves to a held state.
8.  An authorized release operation can move the escrow transaction to
    the released state.

The platform is intended for the Sri Lankan market, with local-currency
payment support through PayHere in the payment workflow.

## Core workflow

### User and profile management

-   User registration and login.
-   JWT-based authentication.
-   User and profile operations.
-   Protected operations use authenticated identity rather than trusting
    arbitrary user IDs supplied by clients.

### Task and bidding

-   Clients create and manage tasks.
-   Freelancers browse tasks and submit bids.
-   Clients can review bids and accept a selected bid.
-   Accepting a bid assigns the task to the freelancer and moves the
    task into its in-progress state.

### Payment and escrow

-   The Payment Service listens for accepted-bid events.
-   A pending escrow transaction is created for the accepted work.
-   Payment initiation parameters are generated for PayHere.
-   Payment callbacks are validated before a successful transaction is
    marked as held.
-   An authorized release operation supports the transition from `HELD`
    to `RELEASED`.

### Notifications

A separate Node.js Notification Service is part of the broader service
design. However, the supplied Compose file currently starts an Alpine
container that runs `sleep infinity`; this is only a placeholder and
does not provide a functioning notification API. Implement and configure
the actual service before describing notifications as an available
feature.

------------------------------------------------------------------------

## Architecture

The application follows a service-oriented / microservices approach.
Each backend service owns a distinct business responsibility and exposes
REST endpoints. Kong provides a single backend entry point, while Nginx
is used in the deployed environment as the HTTPS reverse proxy in front
of the gateway.

``` mermaid
flowchart TD
    U[Browser / User] --> FE[Next.js Frontend]
    FE -->|API requests| NG[Nginx HTTPS Reverse Proxy]
    NG --> K[Kong API Gateway]

    K --> US[User Service<br/>Spring Boot]
    K --> TS[Task Service<br/>Spring Boot]
    K --> PS[Payment Service<br/>Spring Boot]

    US --> PG[(PostgreSQL)]
    TS --> PG
    PS --> PPG[(Payment PostgreSQL)]

    TS -->|BID_ACCEPTED event| R[(Redis)]
    R -->|Consume event| PS

    NS[Notification Service<br/>placeholder in current Compose file]
```

The diagram represents the logical service responsibilities and the
configured Redis event path. Confirm actual gateway routes, database
connections, and deployment topology against the current configuration
before changing or extending this diagram.

### Request path

1.  The user interacts with the Next.js frontend.
2.  The frontend sends API requests to the backend entry point.
3.  Nginx handles HTTPS and reverse-proxies requests to Kong in the
    deployed environment.
4.  Kong applies configured routing and gateway-level policies such as
    rate limiting.
5.  The relevant backend service processes the request and accesses its
    configured data store.

### Asynchronous event path

The Task Service publishes a `BID_ACCEPTED` event when a client accepts
a bid. The Payment Service consumes the event independently and creates
the corresponding pending escrow transaction. This avoids making the
task-acceptance operation depend on a synchronous payment-service
request.

------------------------------------------------------------------------

## Services and responsibilities

  -----------------------------------------------------------------------
  Component               Technology              Responsibility
  ----------------------- ----------------------- -----------------------
  Frontend                Next.js, React,         User interface and
                          TypeScript              marketplace workflows

  User Service            Java, Spring Boot       Registration,
                                                  authentication, users
                                                  and profiles

  Task Service            Java, Spring Boot       Tasks, bids, task
                                                  lifecycle and
                                                  freelancer assignment

  Payment Service         Java, Spring Boot       Payment initiation,
                                                  callback validation and
                                                  escrow lifecycle

  Notification Service    Node.js                 Notification-related
                          (planned/incomplete in  functionality; current
                          supplied Compose file)  Compose service is a
                                                  placeholder

  API Gateway             Kong                    API routing and
                                                  gateway-level policies
                                                  such as rate limiting

  Reverse Proxy           Nginx                   HTTPS termination /
                                                  reverse proxy in the
                                                  deployed environment

  Main database           PostgreSQL              User and task
                                                  relational data, using
                                                  separate logical
                                                  databases

  Payment database        PostgreSQL              Payment and escrow
                                                  persistence

  Event communication     Redis                   Asynchronous
                                                  communication between
                                                  Task and Payment
                                                  services
  -----------------------------------------------------------------------

### User Service

The User Service owns user-related functionality, including
registration, login, JWT generation/validation integration, and profile
operations. It uses Spring Boot and connects to the main PostgreSQL
container.

### Task Service

The Task Service owns task and bidding operations. It manages task
lifecycle rules and freelancer assignment. When a client accepts a bid,
it updates the task state and publishes a `BID_ACCEPTED` event through
Redis.

### Payment Service

The Payment Service owns payment and escrow operations. It consumes
accepted-bid events, creates pending escrow records, generates payment
initiation parameters, validates payment callbacks, and manages escrow
state transitions.

### Notification Service

The current `docker-compose.yml` does **not** build or run the actual
Node.js notification application. It starts a long-running Alpine
placeholder container. Replace this placeholder with the real service
definition, build context, environment, health check, and gateway route
when the service is ready.

------------------------------------------------------------------------

## Technology stack

  -----------------------------------------------------------------------
  Area                                Technologies
  ----------------------------------- -----------------------------------
  Frontend                            Next.js, React, TypeScript,
                                      Tailwind CSS

  Backend                             Java, Spring Boot, Spring Security,
                                      REST APIs

  Additional service runtime          Node.js (notification service is
                                      not operational in the supplied
                                      Compose configuration)

  API gateway                         Kong

  Reverse proxy / HTTPS               Nginx

  Relational databases                PostgreSQL

  Event communication                 Redis

  Containers                          Docker, Docker Compose

  Orchestration learning              Kubernetes

  CI                                  Jenkins, Maven

  Frontend hosting                    Vercel

  Backend hosting                     AWS EC2, Ubuntu, Docker Compose
                                      (deployed environment)
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## Inter-service communication

TaskBridge uses both synchronous REST communication and asynchronous
event communication.

### Synchronous communication

The frontend communicates with backend services through the API gateway.
Kong routes requests to the appropriate service so the frontend does not
need to manage each internal service address independently.

### Asynchronous communication with Redis

The accepted-bid workflow uses Redis-based event communication:

``` mermaid
sequenceDiagram
    participant Client
    participant Task as Task Service
    participant Redis
    participant Payment as Payment Service

    Client->>Task: Accept freelancer bid
    Task->>Task: Assign task and update status
    Task->>Redis: Publish BID_ACCEPTED
    Redis-->>Payment: Deliver event
    Payment->>Payment: Create pending escrow transaction
```

This design reduces direct coupling between Task Service and Payment
Service. The task workflow can publish the event without waiting for the
payment operation to complete synchronously.

------------------------------------------------------------------------

## Authentication and security

The backend uses JWT-based authentication. The relevant services
validate application tokens as part of their security configuration.
Kong is used as the API gateway for routing and gateway-level policies;
it should not be described as the issuer of application authentication
tokens unless that implementation changes.

Important security principles:

-   Keep JWT signing secrets outside source control.
-   Use strong, unique secrets for each environment.
-   Do not commit `.env` files or payment credentials.
-   Validate payment callbacks cryptographically according to the
    payment provider's requirements.
-   Authorize sensitive operations such as escrow release on the
    backend.
-   Restrict direct public access to internal service and database
    ports.
-   Use HTTPS for public traffic.
-   Apply rate limiting at the gateway and consider service-level limits
    for sensitive operations.

------------------------------------------------------------------------

## Payment and escrow workflow

The Payment Service integrates with PayHere for payment initiation and
callback processing.

At a high level:

1.  A client accepts a freelancer's bid.
2.  Task Service publishes `BID_ACCEPTED`.
3.  Payment Service consumes the event and creates a pending escrow
    transaction.
4.  Payment Service prepares payment initiation data.
5.  PayHere processes the payment.
6.  The Payment Service validates the callback before changing the
    transaction state.
7.  A successful payment is moved to `HELD`.
8.  An authorized release operation can move the escrow transaction to
    `RELEASED`.

Payment integrations must be tested using the provider's sandbox/test
environment before live transactions are enabled. Never use real
merchant secrets in local examples or documentation.

------------------------------------------------------------------------

## Repository structure

The following is the intended high-level layout reflected by the project
configuration. Some documentation or optional directories may differ in
the current checkout.

``` text
TaskBridge/
├── frontend/                    # Next.js frontend
├── gateway/                     # Kong gateway configuration and image
│   ├── kong.yml
│   ├── nginx.conf
│   └── Dockerfile
├── services/
│   ├── user-service/            # Spring Boot user service
│   ├── task-service/            # Spring Boot task and bidding service
│   ├── payment-service/         # Spring Boot payment and escrow service
│   └── notification-service/    # Node.js service (incomplete in current Compose setup)
├── docker-compose.yml           # Local multi-container setup
├── init.sql                     # Initial main PostgreSQL databases
├── Makefile                     # Common development commands
├── .gitignore
└── README.md
```

------------------------------------------------------------------------

## Prerequisites

Install the following tools before running the project locally:

-   Git
-   Docker Desktop or Docker Engine
-   Docker Compose plugin (`docker compose`)
-   Java compatible with the Spring Boot services
-   Maven (or use the Maven Wrapper included in each Spring Boot
    service)
-   Node.js and npm for the frontend and Node.js service
-   A PayHere sandbox account and test credentials if testing payment
    initiation/callback functionality

Check the installed versions:

``` bash
git --version
docker --version
docker compose version
java -version
node --version
npm --version
```

------------------------------------------------------------------------

## Local setup

### 1. Clone the repository

``` bash
git clone https://github.com/Niduka292/TaskBridge.git
cd TaskBridge
```

### 2. Configure environment variables

Create a `.env` file in the repository root. Do not commit it.

The supplied Compose configuration references the following variables:

``` dotenv
# Main PostgreSQL instance
POSTGRES_DB_USER=your_local_db_user
POSTGRES_DB_PASS=replace_with_a_strong_local_password
POSTGRES_USER_DB_NAME=TaskBridge
POSTGRES_TASK_DB_NAME=TaskService

# Application authentication
JWT_SECRET=replace_with_a_long_random_secret

# PayHere sandbox credentials
PAYHERE_MERCHANT_ID=your_sandbox_merchant_id
PAYHERE_MERCHANT_SECRET=your_sandbox_merchant_secret
```

The exact variables required by each service may change as the
application evolves. Check each service's `application.yml`,
`application.properties`, and environment configuration before starting
it.

**Important configuration issue:** The supplied `docker-compose.yml`
currently contains a literal password in the `payment-service` and
`payment-postgres` configuration instead of reading it from an
environment variable. Replace that value with a variable such as
`${PAYMENT_DB_PASSWORD}` in both places and add `PAYMENT_DB_PASSWORD` to
your local `.env` before using this Compose file. If the literal
credential has ever been used in a shared or deployed environment,
rotate it. Do not copy the old value into documentation or source
control.

### 3. Start backend containers

``` bash
docker compose up -d --build
```

Or use the Makefile:

``` bash
make build
make up
```

### 4. Check container status

``` bash
docker compose ps
```

### 5. Inspect logs

``` bash
docker compose logs -f
```

To follow one service:

``` bash
docker compose logs -f user-service
docker compose logs -f task-service
docker compose logs -f payment-service
docker compose logs -f gateway
```

### 6. Run the frontend

Open a second terminal:

``` bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by the Next.js development server (commonly
`http://localhost:3000`).

The frontend's API base URL must point to the local gateway during local
development. Configure it using the environment variable expected by the
frontend code; check the frontend configuration rather than assuming a
variable name.

------------------------------------------------------------------------

## Environment configuration

Keep separate environment files/configuration for local development,
staging, and production.

  -----------------------------------------------------------------------
  Variable                            Purpose
  ----------------------------------- -----------------------------------
  `POSTGRES_DB_USER`                  Main PostgreSQL username

  `POSTGRES_DB_PASS`                  Main PostgreSQL password

  `POSTGRES_USER_DB_NAME`             Logical database used by User
                                      Service

  `POSTGRES_TASK_DB_NAME`             Logical database used by Task
                                      Service

  `JWT_SECRET`                        Application JWT signing/validation
                                      secret

  `PAYHERE_MERCHANT_ID`               PayHere merchant identifier

  `PAYHERE_MERCHANT_SECRET`           PayHere merchant secret

  `PAYMENT_DB_PASSWORD`               Recommended variable for the
                                      payment database password after
                                      correcting Compose
  -----------------------------------------------------------------------

Do not publish real values in README files, screenshots, issue trackers,
or commit history.

------------------------------------------------------------------------

## Running the application

### Start all Compose services

``` bash
docker compose up -d
```

### Rebuild images after code changes

``` bash
docker compose up -d --build
```

### Stop containers

``` bash
docker compose down
```

### Stop containers and remove named volumes

``` bash
docker compose down -v
```

> **Warning:** `docker compose down -v` removes the Compose-managed
> database volumes and can permanently delete local database data. Use
> it only when you intentionally want to reset the local databases and
> have backups if needed.

### Run a Spring Boot service directly

The Makefile includes targets for running backend services outside the
Compose application containers:

``` bash
make user
make task
make payment
```

Make sure the required database, Redis, and environment configuration
are available to the locally running service.

### Run the frontend directly

``` bash
make frontend
```

### Run the notification service

``` bash
make notification
```

This target expects a working Node.js application in
`services/notification-service`. The supplied Compose file currently
uses a placeholder container, so this command may not represent a
working notification deployment until the service implementation and
dependencies are in place.

------------------------------------------------------------------------

## Useful Make commands

The repository Makefile defines these commands:

  -----------------------------------------------------------------------
  Command                             Description
  ----------------------------------- -----------------------------------
  `make up`                           Start the Compose stack in detached
                                      mode

  `make down`                         Stop the Compose stack

  `make build`                        Build Compose images

  `make logs`                         Follow logs from the Compose stack

  `make gateway`                      Start the gateway service

  `make frontend`                     Start the frontend development
                                      server

  `make user`                         Run User Service with its Maven
                                      Wrapper

  `make task`                         Run Task Service with its Maven
                                      Wrapper

  `make payment`                      Run Payment Service with its Maven
                                      Wrapper

  `make notification`                 Run the Node.js notification
                                      service (requires implementation)
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## Database setup and persistence

### Main PostgreSQL instance

The Compose configuration starts PostgreSQL 16 and mounts:

-   `postgres_data` as the database data volume.
-   `init.sql` into `/docker-entrypoint-initdb.d/`.

The supplied `init.sql` creates these logical databases:

``` sql
CREATE DATABASE "TaskBridge";
CREATE DATABASE "TaskService";
```

The Compose environment variables select which logical database each
Spring Boot service connects to.

### Payment PostgreSQL instance

A second PostgreSQL container is configured for the `PaymentService`
database. Its data is persisted in the `payment-pgdata` named volume.

### Initialization behaviour

PostgreSQL's Docker entrypoint runs initialization scripts when the
database data directory is first initialized. Editing `init.sql` after
the named volume already exists does not automatically rerun the script.

For a disposable local environment, you can reset the volumes and
recreate the databases:

``` bash
docker compose down -v
docker compose up -d
```

This deletes the local database contents. Back up any data you need
before doing this.

### Redis

Redis is included in the Compose stack for asynchronous event
communication. The main demonstrated event path is `BID_ACCEPTED` from
Task Service to Payment Service.

------------------------------------------------------------------------

## Kubernetes experimentation

The project has also been used to practise Kubernetes locally with
Docker Desktop Kubernetes.

The Kubernetes learning work covers:

-   Namespaces
-   Deployments
-   Services and internal service discovery
-   Pods
-   Health probes
-   PersistentVolumeClaims
-   Port forwarding

Docker Compose is used for the supplied local multi-container setup.
Kubernetes deployment should be treated as a separate deployment
configuration and learning environment; do not assume that running
`make up` deploys the application to Kubernetes.

------------------------------------------------------------------------

## Continuous integration

A Jenkins pipeline is used for Continuous Integration. The described
pipeline:

1.  Checks out the source code from GitHub.
2.  Builds the Spring Boot services using Maven.
3.  Produces JAR artifacts.
4.  Builds Docker images for the services.

The current pipeline automates the build process. Kubernetes deployment
remains a separate manual operation, so this should be described as CI
rather than a fully automated Continuous Deployment pipeline.

------------------------------------------------------------------------

## Deployment overview

The deployed setup described for the project uses:

-   **Frontend:** Next.js hosted on Vercel.
-   **Backend host:** AWS EC2 running Ubuntu.
-   **Containers:** Docker Compose for the backend services and
    supporting infrastructure.
-   **HTTPS / reverse proxy:** Nginx.
-   **API routing:** Kong API Gateway.
-   **Data and messaging:** PostgreSQL and Redis containers.

The production deployment configuration can differ from the local
Compose file. Keep hostnames, secrets, database endpoints, gateway
routes, TLS certificates, and environment variables specific to each
environment.

Before making deployment changes, back up the databases and verify the
current AWS security-group and host-firewall rules. Public traffic
should normally reach the application through the intended HTTPS entry
point; internal service, PostgreSQL, and Redis ports should not be
exposed directly to the public internet.

------------------------------------------------------------------------

## Troubleshooting

### A container exits or fails to start

``` bash
docker compose ps
docker compose logs <service-name>
```

Check the service's environment variables, image build, port
configuration, and dependencies.

### A Spring Boot service cannot connect to PostgreSQL

-   Confirm the PostgreSQL container is healthy.
-   Check the database name, username, and password.
-   From one container to another, use the Compose service name (for
    example, `postgres`) as the hostname, not `localhost`.
-   Confirm that the database was created by the initialization script.

### A service cannot connect to Redis

-   Confirm the Redis container is running.
-   Use `redis` as the hostname from another Compose service.
-   Confirm the configured Redis port is `6379`.

### Gateway requests fail

-   Check the gateway container logs.
-   Verify the route and upstream service names in the Kong
    configuration.
-   Confirm that the target service is running and listening on the
    expected container port.
-   Check gateway-level rate limiting if requests return HTTP `429`.

### Authentication returns HTTP 401 or 403

-   Obtain a fresh application token.
-   Confirm the token is being sent in the expected Authorization header
    format.
-   Confirm the relevant services use compatible JWT configuration.
-   Check token expiry and service logs.
-   Do not disable authentication or rate limiting as a first debugging
    step.

### Database initialization changes do not take effect

The initialization script is only automatically applied when the
PostgreSQL data directory is first initialized. If the named volume
already exists, apply the required SQL migration manually or
intentionally recreate a disposable local volume.

------------------------------------------------------------------------

## Security considerations

Before using this project with real users or payments:

-   Replace all development credentials and rotate any credentials that
    were exposed.
-   Remove hardcoded database passwords from Compose files.
-   Keep `.env` and all secret-bearing files out of Git.
-   Restrict inbound EC2 security-group rules and host firewall rules.
-   Do not expose PostgreSQL, Redis, or internal service ports publicly.
-   Use HTTPS for all public application traffic.
-   Store production secrets in a managed secret store rather than in
    source code.
-   Use least-privilege database users and AWS IAM policies.
-   Validate payment callbacks and make payment state transitions
    idempotent.
-   Back up databases and periodically test restoration.
-   Configure centralized logs, metrics, and alerts for production
    services.
-   Keep dependencies, base images, and server packages updated.

------------------------------------------------------------------------

## Future improvements

Potential next steps for the project include:

-   Complete and deploy the Notification Service.
-   Add automated integration tests for task acceptance and escrow event
    processing.
-   Add event retry handling, dead-letter handling, and idempotency for
    asynchronous workflows.
-   Add service health endpoints and stronger container health checks.
-   Publish versioned images to Amazon Elastic Container Registry (ECR).
-   Improve observability with CloudWatch metrics, logs, dashboards, and
    alarms.
-   Evaluate Amazon RDS for managed PostgreSQL and Amazon S3 for object
    storage.
-   Deploy container workloads using Amazon ECS / Fargate as a learning
    and scalability exercise.
-   Strengthen CI with automated tests, image scanning, and controlled
    deployment stages.
-   Add API documentation and maintain an up-to-date architecture
    diagram.

------------------------------------------------------------------------

## Project links

-   **GitHub:** https://github.com/Niduka292/TaskBridge

------------------------------------------------------------------------

## Contributing

1.  Fork the repository.
2.  Create a feature branch.
3.  Make focused changes and add or update tests.
4.  Run the relevant service builds and tests.
5.  Open a pull request describing the change and any configuration or
    database migration requirements.

Do not include credentials, production data, private keys, or payment
secrets in commits or pull requests.

------------------------------------------------------------------------

## License

No license is specified in this README. Add a `LICENSE` file and update
this section if you intend to distribute the project under a particular
open-source license.
