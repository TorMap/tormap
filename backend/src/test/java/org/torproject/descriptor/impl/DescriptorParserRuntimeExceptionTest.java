package org.torproject.descriptor.impl;

import org.junit.jupiter.api.Test;
import org.torproject.descriptor.Descriptor;
import org.torproject.descriptor.UnparseableDescriptor;

import java.util.ArrayList;
import java.util.Base64;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Local patch to metrics-lib 2.28.0: a RuntimeException from a descriptor type that DescriptorParserImpl does not parse
 * through parseOneDescriptor makes the file unparseable instead of escaping the parser. Inputs found by
 * DescriptorParserFuzzer (issue #782).
 */
class DescriptorParserRuntimeExceptionTest {

  private static List<Descriptor> parse(String base64) {
    List<Descriptor> descriptors = new ArrayList<>();
    new DescriptorParserImpl()
        .parseDescriptors(Base64.getDecoder().decode(base64), null, "descriptor")
        .forEach(descriptors::add);
    return descriptors;
  }

  @Test
  void torperfResultWithoutResultLineIsUnparseable() {
    // "@type torperf 1.\n@m"
    List<Descriptor> descriptors = parse("QHR5cGUgdG9ycGVyZiAxLgpAbQ==");
    assertEquals(1, descriptors.size());
    UnparseableDescriptor unparseable = assertInstanceOf(UnparseableDescriptor.class, descriptors.get(0));
    assertInstanceOf(RuntimeException.class, unparseable.getDescriptorParseException().getCause());
  }

  @Test
  void bandwidthFileWithoutTimestampIsUnparseable() {
    // "@type bandwidth-file 1.\np"
    List<Descriptor> descriptors = parse("QHR5cGUgYmFuZHdpZHRoLWZpbGUgMS4KcA==");
    assertEquals(1, descriptors.size());
    assertInstanceOf(UnparseableDescriptor.class, descriptors.get(0));
  }
}
