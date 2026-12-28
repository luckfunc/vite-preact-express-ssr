.PHONY: dev build start test lint lint-fix bench clean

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

bench:
	pnpm bench

clean:
	rm -rf dist target benchmarks/.bin
