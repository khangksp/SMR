"""Import từng module handler để các decorator @socketio.on(...) được đăng ký.
Handler KHÔNG chứa business logic — chỉ nhận event, gọi service, rồi emit kết quả cho
room `meeting_<id>` (cùng luật 1 chiều `sockets → services → models` như `routes → services → models`).
"""

from . import attendance  # noqa: F401
from . import auth  # noqa: F401
from . import media  # noqa: F401
from . import meeting_room  # noqa: F401
from . import presence  # noqa: F401
from . import speaking  # noqa: F401
from . import voting  # noqa: F401
from . import webrtc_signal  # noqa: F401
