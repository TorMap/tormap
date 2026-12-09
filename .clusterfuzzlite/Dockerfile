# Build image for the backend's Jazzer fuzz targets (backend/src/fuzz), see README.md in this directory.
# Images are pinned by digest and updated by Renovate.
FROM gcr.io/oss-fuzz-base/base-builder-jvm@sha256:0cec8eedba99060b8fe93deb62a4fe0d2244f316dd31e09fee1def11aeb21a57
# The base image only has Java 17, the backend needs Java 25 to build and run
COPY --from=eclipse-temurin:25-jdk@sha256:ec6878be752d11efdc4618176477c8056a7fd6945c63bd2d0a9b2d052323bbee /opt/java/openjdk $SRC/jdk
COPY . $SRC/tormap
WORKDIR $SRC/tormap
COPY .clusterfuzzlite/build.sh $SRC/
