IMAGE := click-n-load-anywhere-dev
RUN := docker run --rm $(shell [ -t 0 ] && echo -it) -u $(shell id -u):$(shell id -g) -v $(CURDIR):/app $(IMAGE)

.PHONY: help image install dev lint test build shell clean

help:
	@grep -E '^[a-z]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-8s %s\n", $$1, $$2}'

image: ## build the dev image
	docker build -t $(IMAGE) .

node_modules: package.json package-lock.json | image
	$(RUN) npm ci
	@touch node_modules

install: node_modules ## install dependencies

dev: node_modules ## run the test link site and Click'n'Load server
	@# Host network: the fixtures listen on 127.0.0.1, for the host browser. Not for test: it expects nothing on 9666.
	$(subst docker run,docker run --network host,$(RUN)) npm run fixtures

lint: node_modules ## web-ext lint
	$(RUN) npm run lint

test: node_modules ## end-to-end test in Chromium
	$(RUN) npm test

build: node_modules ## dist/*.zip for both stores
	$(RUN) npm run build

shell: image ## shell in the dev container
	$(RUN) bash

clean: ## remove node_modules and dist
	rm -rf node_modules dist
