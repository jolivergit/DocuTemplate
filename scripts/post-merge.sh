#!/bin/bash
set -e
npm install
npm run db:migrate:workspaces
npm run db:migrate:project-work
npm run db:migrate:project-setup
npm run db:migrate:project-log
npm run db:migrate:project-documents
npm run db:push
