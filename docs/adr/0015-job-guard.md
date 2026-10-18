# ADR 0015: Job guard

## Status

Accepted as the CPU and memory row. No worker host is connected.

## Decision

The memory cap is the pilot upload ceiling. The chunk cap is the pilot chunk ceiling. A job that reaches the lease age is stopped. The check does not kill a process. The caller stops the job.

These caps are not a measured worker benchmark. Raising them waits for a benchmark that has not been run.
