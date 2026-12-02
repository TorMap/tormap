# Build image for the backend's Jazzer fuzz targets (backend/src/fuzz), see README.md in this directory.
# Images are pinned by digest and updated by Renovate.
FROM gcr.io/oss-fuzz-base/base-builder-jvm@sha256:3db2e9d72f98dad329bc0f96d201bd57a98d045b21f5fd87dd5a38e16f587810
# The base image only has Java 17, the backend needs Java 25 to build and run
COPY --from=eclipse-temurin:25-jdk@sha256:eb239215d8ac266fa3bee3a79b24274dcfb53ce7e762d24d2147685435b1aaec /opt/java/openjdk $SRC/jdk
COPY . $SRC/tormap
WORKDIR $SRC/tormap
COPY .clusterfuzzlite/build.sh $SRC/
