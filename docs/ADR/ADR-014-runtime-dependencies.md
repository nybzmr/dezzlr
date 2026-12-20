# ADR 014 · Install API runtime dependencies separately

**Status** Accepted

**Date reviewed** 2026-12-21

## Context

The API imports Express for static assets and middleware. The previous lockfile made Express available through a Swagger package. Removing that unused package exposed the missing declaration on a fresh install. Copying the build dependency tree into production could also conceal a runtime import from a development tool.

## Options

- Copy the builder's dependencies. This saves an install but ships compilers and tests and makes runtime availability depend on build tools.
- Prune the builder tree. This avoids a second clean install but modifies a tree already shared by build steps.
- Install the API and shared workspaces from the lockfile with development dependencies omitted. This adds an install layer and exercises the actual runtime dependency graph.

## Decision

Use a separate production install without optional packages in the [API runner](../../apps/api/Dockerfile). Declare runtime imports in their owning packages and declare build and test dependencies in the workspaces that use them. Keep the same lockfile for both stages.

## Consequences

A manifest change invalidates the install layer. CI checks package declarations and starts the image against disposable MySQL. The boot probe checks that the application answers HTTP and selected build tools cannot resolve. Lazy paths still need feature tests.

## Evidence

[Production boot and recovery tests](../../scripts/production.test.mjs) and [findings 61 and 62](../review/FINDINGS.md#workspace-cleanup).
