.PHONY: dev build start test lint lint-fix clean

dev:
	pnpm dev

build:
	pnpm build

start:
	pnpm start

test:
	pnpm test

lint:
	pnpm lint

lint-fix:
	pnpm lint:fix

clean:
	rm -rf dist target
