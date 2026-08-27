from django.urls import path
from . import views

urlpatterns = [
    path("", views.home, name="home"),
    path("consult/new/", views.new_consultation, name="new_consultation"),
    path("consult/<uuid:pk>/", views.consult, name="consult"),
    path("api/consult/<uuid:pk>/message/", views.send_message, name="send_message"),
]
