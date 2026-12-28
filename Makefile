.PHONY: dev build test lint screenshots image

# Everything runs in Docker as your uid/gid; the host only needs Docker and make.
IMAGE := click-n-load-anywhere-dev
RUN = docker run --rm --init $(shell [ -t 0 ] && echo -it) -u $(shell id -u):$(shell id -g) -v $(CURDIR):/app $(ARGS) $(IMAGE)

# A test link site and a Click'n'Load server to try the extension against. Load src/ in your
# browser; after a change, reload it there. Host network: the browser has to reach both.
dev: ARGS := --network host
dev: node_modules
	$(RUN) npm run fixtures

# dist/click-n-load-anywhere-{chrome,firefox}-<version>.zip
build: node_modules
	$(RUN) npm run build

# End-to-end test in Chromium.
test: node_modules
	$(RUN) npm test

lint: node_modules
	$(RUN) npm run lint

# Retakes assets/store/*.png.
screenshots: node_modules
	$(RUN) npm run screenshots

image:
	@docker build -q -t $(IMAGE) . > /dev/null

node_modules: package.json package-lock.json | image
	$(RUN) npm ci --no-audit --no-fund
	@touch node_modules
