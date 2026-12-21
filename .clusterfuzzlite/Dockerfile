# Build image for the backend's Jazzer fuzz targets (backend/src/fuzz), see README.md in this directory.
# Images are pinned by digest and updated by Renovate.
FROM gcr.io/oss-fuzz-base/base-builder-jvm@sha256:d12a3d79b85cb6b75c728cb2af79ff8da963ed31155ce87771751b1caea3961c
# The base image only has Java 17, the backend needs Java 25 to build and run
COPY --from=eclipse-temurin:25-jdk@sha256:a3004be8af9de358fb952d3535a3c3475d16d32430b9dff29f91a6fb8f9c8677 /opt/java/openjdk $SRC/jdk
COPY . $SRC/tormap
WORKDIR $SRC/tormap
COPY .clusterfuzzlite/build.sh $SRC/
