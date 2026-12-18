package com.juguang.media;

import static org.junit.jupiter.api.Assertions.*;
import com.juguang.common.Failure;
import java.awt.image.BufferedImage;
import java.nio.file.*;
import javax.imageio.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ImageValidationTest {
  @TempDir Path dir;
  @Test void acceptsAnimatedGifOnlyForAds() throws Exception {
    var path=dir.resolve("renamed.bin");
    var writer=ImageIO.getImageWritersByFormatName("gif").next();
    try(var output=ImageIO.createImageOutputStream(path.toFile())) {
      writer.setOutput(output);writer.prepareWriteSequence(null);
      writer.writeToSequence(new IIOImage(new BufferedImage(4,4,BufferedImage.TYPE_INT_RGB),null,null),null);
      writer.writeToSequence(new IIOImage(new BufferedImage(4,4,BufferedImage.TYPE_INT_RGB),null,null),null);
      writer.endWriteSequence();
    } finally {writer.dispose();}
    assertEquals("image/gif",Media.validateImage(path,true));
    assertEquals("INVALID_IMAGE",assertThrows(Failure.class,()->Media.validateImage(path,false)).code);
  }
  @Test void rejectsSpoofedAndOversizeImages() throws Exception {
    var fake=dir.resolve("fake.gif");Files.writeString(fake,"<script>alert('x')</script>");
    assertThrows(Failure.class,()->Media.validateImage(fake,true));
    var huge=dir.resolve("huge.png");
    ImageIO.write(new BufferedImage(4097,1,BufferedImage.TYPE_INT_RGB),"png",huge.toFile());
    assertThrows(Failure.class,()->Media.validateImage(huge,true));
  }
  @Test void detectsActualFormatInsteadOfFilename() throws Exception {
    var png=dir.resolve("misleading.jpg");
    ImageIO.write(new BufferedImage(4,4,BufferedImage.TYPE_INT_RGB),"png",png.toFile());
    assertEquals("image/png",Media.validateImage(png,true));
    assertEquals("image/png",Media.validateImage(png,false));
  }
}
