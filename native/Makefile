CC      ?= gcc
MARCH   ?= x86-64
CFLAGS  := -O3 -Wall -Wextra -std=gnu99 -fPIC -march=$(MARCH)
LDFLAGS := -shared -lasound -lpthread -lm
TARGET  := ../libstarfish_dsp.so

.PHONY: all clean check

all: $(TARGET)

$(TARGET): starfish_dsp.c starfish_gfx.c
	$(CC) $(CFLAGS) -o $@ starfish_dsp.c starfish_gfx.c $(LDFLAGS)

# Quick syntax & ABI compile check on machines without libasound2-dev
check:
	$(CC) -O2 -Wall -Wextra -Werror -std=gnu99 -fPIC -DNO_ALSA -shared -o /tmp/libstarfish_dsp_check.so starfish_dsp.c starfish_gfx.c -lpthread -lm
	rm -f /tmp/libstarfish_dsp_check.so

clean:
	rm -f $(TARGET)
