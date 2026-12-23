# ADR 014 · Install API runtime dependencies separately

This record explains the image dependency policy for release engineers.

**Status** Accepted

## Context

The API imports Express directly. Transitive installation can hide missing package declarations until production startup.

## Options

- Copy the builder's dependencies. This saves an install but ships compilers and tests and makes runtime availability depend on build tools.
- Prune the builder tree. This avoids a second clean install but modifies a tree already shared by build steps.
- Install the API and shared workspaces from the lockfile with development dependencies omitted. This adds an install layer and exercises the actual runtime dependency graph.

## Decision

The [API runner](../../apps/api/Dockerfile) installs production dependencies without optional packages. Each workspace declares its runtime imports. Both image stages use the same lockfile.

## Consequences

A manifest change invalidates the install layer. CI checks package declarations and starts the image against disposable MySQL. The boot probe checks that the application answers HTTP and selected build tools cannot resolve. Lazy paths still need feature tests.

## Evidence

[Production boot and recovery tests](../../scripts/production.test.mjs).
